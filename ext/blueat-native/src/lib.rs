/*
 * [INPUT]: NSH 引擎任务与回调、设备扫描及后台传输。
 * [OUTPUT]: blueat-native 的 Transport、TransportSession 和事件类型。
 * [POS]: nshm 导出边界。TSX 的 Promise 和订阅都在引擎线程结算。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

mod ble;
mod devices;
#[cfg(target_os = "macos")]
mod macos_ble;
mod ports;
mod serial;
mod transport;
#[cfg(target_os = "windows")]
mod windows_ports;
pub use ble::BleIssue;
pub use devices::{DeviceInfo, DeviceKind, DeviceScan};
pub use ports::PortKind;

use nsh_core::prelude::*;
use std::{cell::RefCell, rc::Rc};
use transport::{Event, Launch, Worker};

/// 注册 TSX 可调用的设备扫描与传输会话。
#[native_module("blueat-native")]
fn native(registry: &mut Registry) {
    registry.module::<Transport>().class::<TransportSession>();
}

/// BLE 与串口的设备扫描服务。
#[module]
pub struct Transport;

#[module]
impl Transport {
    /// 并行扫描 BLE 与串口。两者之一不可用时返回另一侧设备。
    pub async fn list_devices() -> DeviceScan {
        devices::scan().await
    }
}

/// 传输事件方向与生命周期。
#[derive(Clone, Copy, PropEnum)]
pub enum TransportEventKind {
    /// 已交给传输的字节。
    Tx,
    /// 从传输接收的字节。
    Rx,
    /// 系统报告链路中断。
    Disconnect,
}

/// 后台驱动交给 TSX 的事件。
#[derive(JsObject)]
pub struct TransportEvent {
    /// 事件种类。
    kind: TransportEventKind,
    /// 收发字节。
    bytes: Option<Vec<u8>>,
    /// 系统报告的断开原因。
    detail: Option<String>,
}

impl From<Event> for TransportEvent {
    fn from(event: Event) -> Self {
        match event {
            Event::Written(bytes) => Self {
                kind: TransportEventKind::Tx,
                bytes: Some(bytes),
                detail: None,
            },
            Event::Data(bytes) => Self {
                kind: TransportEventKind::Rx,
                bytes: Some(bytes),
                detail: None,
            },
            Event::Disconnect(detail) => Self {
                kind: TransportEventKind::Disconnect,
                bytes: None,
                detail: Some(detail),
            },
        }
    }
}

type Listener = Rc<Callback<TransportEvent>>;

/// 持有一个 BLE 或串口驱动的会话。
#[derive(Default)]
#[class]
pub struct TransportSession {
    worker: Option<Worker>,
    listener: Rc<RefCell<Option<Listener>>>,
}

#[class]
impl TransportSession {
    /// 创建尚未连接的会话。
    pub fn new() -> Self {
        Self::default()
    }

    /// 替换会话的事件监听器。返回可停止当前订阅的函数。
    pub fn on_event(&mut self, #[args(event)] listener: Callback<TransportEvent>) -> Stop {
        let listener = Rc::new(listener);
        self.listener.replace(Some(Rc::clone(&listener)));
        let registration = Rc::downgrade(&listener);
        let slot = Rc::downgrade(&self.listener);
        Stop::new(move || {
            if let (Some(slot), Some(registration)) = (slot.upgrade(), registration.upgrade()) {
                let current = slot
                    .borrow()
                    .as_ref()
                    .is_some_and(|listener| Rc::ptr_eq(listener, &registration));
                if current {
                    slot.replace(None);
                }
            }
        })
    }

    /// 异步打开设备。虚拟串口默认使用 9600，BLE 通过 FFE1 接收。
    pub async fn open(
        this: Instance<Self>,
        kind: DeviceKind,
        id: String,
        baud: Option<u32>,
    ) -> Result<(), String> {
        let target = kind.target(&id, baud)?;
        let (ready, mut events, listener) = this.with_mut(|session| {
            if session.worker.as_ref().is_some_and(Worker::active) {
                return Err("The session already has an open transport".to_owned());
            }
            let Launch {
                worker,
                ready,
                events,
            } = Worker::start(target)?;
            session.worker = Some(worker);
            Ok((ready, events, Rc::downgrade(&session.listener)))
        })?;

        // 后台驱动只发送数据。Callback 留在 NSH 引擎线程。
        spawn(async move {
            while let Some(event) = events.recv().await {
                let Some(slot) = listener.upgrade() else {
                    break;
                };
                if let Some(callback) = slot.borrow().as_ref() {
                    callback.post(event.into());
                }
            }
        });
        ready.await.map_err(|error| error.to_string())?
    }

    /// 等待后台驱动退出并释放设备。
    pub async fn close(this: Instance<Self>) {
        let finished = this.with(|session| session.worker.as_ref().map(Worker::stop));
        if let Some(finished) = finished {
            Worker::wait_for_stop(finished).await;
        }
    }

    /// 异步写入字节。写入失败时拒绝 Promise。
    pub async fn write(this: Instance<Self>, bytes: Vec<u8>) -> Result<(), String> {
        let reply = this.with(|session| {
            session
                .worker
                .as_ref()
                .ok_or_else(|| "The transport is closed".to_owned())?
                .write(bytes)
        })?;
        reply.await.map_err(|error| error.to_string())?
    }
}
