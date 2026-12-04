/*
 * [INPUT]: serialport 设备及跨线程写入请求。
 * [OUTPUT]: 串口驱动、写入结果和有序接收事件。
 * [POS]: 串口文件描述符的唯一所有者。经 transport 的公共通道通信。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

use serialport::{DataBits, FlowControl, Parity, SerialPort, StopBits};
use std::{
    io::{self, ErrorKind},
    time::Duration,
};
use tokio::sync::{mpsc, watch};

use crate::transport::{Driver, Event, WriteRequest};

const IO_TIMEOUT: Duration = Duration::from_millis(60);
const READ_BYTES: usize = 512;

pub(super) fn run(path: String, baud: u32, driver: Driver) {
    let Driver {
        requests,
        events,
        ready,
        stopping,
        finished: _finished,
    } = driver;
    let mut port = match open_port(&path, baud) {
        Ok(port) => port,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    if *stopping.borrow() || ready.send(Ok(())).is_err() {
        return;
    }

    let result = transfer(&mut *port, &path, requests, &events, &stopping);
    drop(port);
    if let Err(error) = result
        && !*stopping.borrow()
    {
        let _ = events.blocking_send(Event::Disconnect(error.to_string()));
    }
}

fn open_port(path: &str, baud: u32) -> Result<Box<dyn SerialPort>, String> {
    serialport::new(path, baud)
        .data_bits(DataBits::Eight)
        .stop_bits(StopBits::One)
        .parity(Parity::None)
        .flow_control(FlowControl::None)
        .timeout(IO_TIMEOUT)
        .open()
        .map_err(|error| error.to_string())
}

fn transfer(
    port: &mut dyn SerialPort,
    #[cfg_attr(not(unix), allow(unused_variables))] path: &str,
    mut requests: mpsc::Receiver<WriteRequest>,
    events: &mpsc::Sender<Event>,
    stopping: &watch::Receiver<bool>,
) -> io::Result<()> {
    let mut buf = [0; READ_BYTES];
    while !*stopping.borrow() {
        if let Ok(request) = requests.try_recv() {
            let written = port.write_all(&request.bytes);
            let reply = written
                .as_ref()
                .map(|_| ())
                .map_err(|error| error.to_string());
            let _ = request.result.send(reply);
            written?;
            if events.blocking_send(Event::Written(request.bytes)).is_err() {
                break;
            }
        }

        match port.read(&mut buf) {
            Ok(0) => {
                return Err(io::Error::new(
                    ErrorKind::UnexpectedEof,
                    "Serial port reached EOF",
                ));
            }
            Ok(count) => {
                if events
                    .blocking_send(Event::Data(buf[..count].to_vec()))
                    .is_err()
                {
                    break;
                }
            }
            Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) => {
                #[cfg(unix)]
                if matches!(std::path::Path::new(path).try_exists(), Ok(false)) {
                    return Err(io::Error::new(
                        ErrorKind::NotFound,
                        "Serial device was removed",
                    ));
                }
            }
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::transport::{Launch, Target, Worker};
    use serialport::TTYPort;
    use std::{
        io::{Read, Write},
        thread,
        time::Instant,
    };

    fn receive(events: &mut mpsc::Receiver<Event>) -> Event {
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            match events.try_recv() {
                Ok(event) => return event,
                Err(mpsc::error::TryRecvError::Empty) if Instant::now() < deadline => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(error) => panic!("serial event missing: {error}"),
            }
        }
    }

    #[test]
    fn exchanges_bytes_and_reports_a_closed_peer() {
        let (mut peer, endpoint) = TTYPort::pair().unwrap();
        let path = endpoint.name().unwrap();
        drop(endpoint);
        peer.set_timeout(Duration::from_secs(1)).unwrap();

        // macOS PTY 不实现 IOSSIOSPEED。测试显式跳过该 ioctl。
        let pty_baud = if cfg!(target_os = "macos") { 0 } else { 9600 };
        let Launch {
            worker,
            ready,
            mut events,
        } = Worker::start(Target::Serial {
            path,
            baud: Some(pty_baud),
        })
        .unwrap();
        ready.blocking_recv().unwrap().unwrap();
        worker
            .write(b"AT\r\n".to_vec())
            .unwrap()
            .blocking_recv()
            .unwrap()
            .unwrap();

        let mut wire = [0; 4];
        peer.read_exact(&mut wire).unwrap();
        assert_eq!(&wire, b"AT\r\n");
        assert!(matches!(receive(&mut events), Event::Written(bytes) if bytes == b"AT\r\n"));

        peer.write_all(b"+O").unwrap();
        assert!(matches!(receive(&mut events), Event::Data(bytes) if bytes == b"+O"));
        peer.write_all(b"K\r\n").unwrap();
        assert!(matches!(receive(&mut events), Event::Data(bytes) if bytes == b"K\r\n"));

        drop(peer);
        assert!(matches!(receive(&mut events), Event::Disconnect(reason) if !reason.is_empty()));
    }

    #[test]
    fn a_failed_open_returns_an_error() {
        let Launch { ready, .. } = Worker::start(Target::Serial {
            path: String::new(),
            baud: Some(9600),
        })
        .unwrap();
        assert!(ready.blocking_recv().unwrap().is_err());
    }
}
