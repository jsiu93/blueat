// [INPUT]: BLE 与串口驱动及 NSH 后台执行器。
// [OUTPUT]: 两种传输共用的写入请求、事件与会话生命周期。
// [POS]: 驱动由同一工作句柄启停。完成信号在驱动释放资源后关闭。
// [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

use std::thread;

use nsh_core::prelude::background;
use tokio::sync::{mpsc, oneshot, watch};

use crate::{ble, serial};

const CHANNEL_CAPACITY: usize = 32;
const DEFAULT_BAUD: u32 = 9600;

pub(super) enum Target {
    Ble(String),
    Serial { path: String, baud: Option<u32> },
}

pub(super) enum Event {
    Written(Vec<u8>),
    Data(Vec<u8>),
    Disconnect(String),
}

pub(super) struct WriteRequest {
    pub bytes: Vec<u8>,
    pub result: oneshot::Sender<Result<(), String>>,
}

pub(super) struct Driver {
    pub requests: mpsc::Receiver<WriteRequest>,
    pub events: mpsc::Sender<Event>,
    pub ready: oneshot::Sender<Result<(), String>>,
    pub stopping: watch::Receiver<bool>,
    pub finished: watch::Sender<()>,
}

pub(super) struct Worker {
    requests: mpsc::Sender<WriteRequest>,
    stopping: watch::Sender<bool>,
    finished: watch::Receiver<()>,
}

pub(super) struct Launch {
    pub worker: Worker,
    pub ready: oneshot::Receiver<Result<(), String>>,
    pub events: mpsc::Receiver<Event>,
}

impl Worker {
    pub fn start(target: Target) -> Result<Launch, String> {
        let (requests, request_rx) = mpsc::channel(CHANNEL_CAPACITY);
        let (event_tx, events) = mpsc::channel(CHANNEL_CAPACITY);
        let (ready_tx, ready) = oneshot::channel();
        let (stopping, stop_rx) = watch::channel(false);
        let (finished_tx, finished) = watch::channel(());

        let driver = Driver {
            requests: request_rx,
            events: event_tx,
            ready: ready_tx,
            stopping: stop_rx,
            finished: finished_tx,
        };
        match target {
            Target::Ble(id) => {
                background(ble::run(id, driver));
            }
            Target::Serial { path, baud } => {
                thread::Builder::new()
                    .name("blueat-serial".into())
                    .spawn(move || serial::run(path, baud.unwrap_or(DEFAULT_BAUD), driver))
                    .map_err(|error| error.to_string())?;
            }
        }

        Ok(Launch {
            worker: Self {
                requests,
                stopping,
                finished,
            },
            ready,
            events,
        })
    }

    pub fn active(&self) -> bool {
        self.finished.has_changed().is_ok()
    }

    pub fn stop(&self) -> watch::Receiver<()> {
        self.stopping.send_replace(true);
        self.finished.clone()
    }

    pub async fn wait_for_stop(mut finished: watch::Receiver<()>) {
        let _ = finished.changed().await;
    }

    pub fn write(&self, bytes: Vec<u8>) -> Result<oneshot::Receiver<Result<(), String>>, String> {
        if *self.stopping.borrow() {
            return Err("The transport is closing".into());
        }
        let (result, reply) = oneshot::channel();
        self.requests
            .try_send(WriteRequest { bytes, result })
            .map_err(|error| error.to_string())?;
        Ok(reply)
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.stop();
    }
}
