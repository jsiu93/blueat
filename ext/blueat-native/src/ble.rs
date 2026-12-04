// [INPUT]: btleplug 的中心适配器、BT578 的 FFE0/FFE1 与公共传输通道。
// [OUTPUT]: BLE 扫描记录和收发、断开事件。
// [POS]: 中心适配器由扫描和连接共用，单个会话独占 GATT 写入序列。
// [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

use std::{collections::HashSet, pin::Pin, time::Duration};

use btleplug::{
    api::{
        Central, CentralEvent, CentralState, CharPropFlags, Characteristic, Manager as _,
        Peripheral as _, PeripheralProperties, ScanFilter, ValueNotification, WriteType,
    },
    platform::{Adapter, Manager, Peripheral},
};
use futures::{Stream, StreamExt};
use nsh_core::prelude::PropEnum;
use tokio::{
    select,
    sync::{Mutex, OnceCell, mpsc, watch},
    time::{Instant, timeout, timeout_at},
};
use uuid::Uuid;

use crate::transport::{Driver, Event, WriteRequest};

const BT578_NAME: &str = "BT578_BLE";
const SERVICE: Uuid = Uuid::from_u128(0x0000ffe0_0000_1000_8000_00805f9b34fb);
const DATA: Uuid = Uuid::from_u128(0x0000ffe1_0000_1000_8000_00805f9b34fb);
const SCAN_FOR: Duration = Duration::from_secs(4);
const INIT_TIMEOUT: Duration = Duration::from_secs(25);
const CONTROL_TIMEOUT: Duration = Duration::from_secs(3);
const OPEN_TIMEOUT: Duration = Duration::from_secs(10);
const WRITE_TIMEOUT: Duration = Duration::from_millis(1200);
// 默认 ATT MTU 23 字节，扣除写入操作码和句柄后剩 20 字节。
const ATT_PAYLOAD: usize = 20;

static ADAPTERS: OnceCell<Vec<Adapter>> = OnceCell::const_new();
static SCANNING: Mutex<()> = Mutex::const_new(());

/// BLE 扫描阶段可向用户报告的状态。
#[derive(Clone, Copy, Debug, PropEnum)]
pub enum BleIssue {
    /// macOS 宿主缺少蓝牙用途声明。
    MissingUsageDescription,
    /// 系统拒绝或限制蓝牙权限。
    Permission,
    /// 蓝牙适配器已关闭。
    PoweredOff,
    /// 适配器或扫描服务不可用。
    Unavailable,
}

pub(super) struct Advertisement {
    pub id: String,
    pub name: String,
    pub rssi: Option<i16>,
    pub named_bt578: bool,
}

async fn adapter() -> Result<&'static Adapter, BleIssue> {
    #[cfg(target_os = "macos")]
    crate::macos_ble::check_access()?;
    let adapters = timeout(
        INIT_TIMEOUT,
        ADAPTERS.get_or_try_init(|| async { Manager::new().await?.adapters().await }),
    )
    .await;
    #[cfg(target_os = "macos")]
    crate::macos_ble::check_access()?;
    let adapters = adapters
        .map_err(|_| BleIssue::Unavailable)?
        .map_err(|_| BleIssue::Unavailable)?;

    let mut powered_off = false;
    for adapter in adapters {
        match timeout(CONTROL_TIMEOUT, adapter.adapter_state()).await {
            Ok(Ok(CentralState::PoweredOn)) => return Ok(adapter),
            Ok(Ok(CentralState::PoweredOff)) => powered_off = true,
            _ => {}
        }
    }
    Err(if powered_off {
        BleIssue::PoweredOff
    } else {
        BleIssue::Unavailable
    })
}

fn advertisement(id: String, properties: PeripheralProperties) -> Option<Advertisement> {
    let names = [properties.advertisement_name, properties.local_name];
    let named = |name: &String| name.to_ascii_uppercase().starts_with(BT578_NAME);
    let bt578_name = names.iter().flatten().find(|name| named(name));
    if bt578_name.is_none() && !properties.services.contains(&SERVICE) {
        return None;
    }
    let name = bt578_name.or_else(|| names.iter().flatten().find(|name| !name.is_empty()));
    Some(Advertisement {
        name: name.cloned().unwrap_or_else(|| id.clone()),
        id,
        rssi: properties.rssi,
        named_bt578: bt578_name.is_some(),
    })
}

pub(super) async fn scan() -> Result<Vec<Advertisement>, BleIssue> {
    let _scan = SCANNING.try_lock().map_err(|_| BleIssue::Unavailable)?;
    let adapter = adapter().await?;
    let mut events = timed(CONTROL_TIMEOUT, adapter.events())
        .await
        .map_err(|_| BleIssue::Unavailable)?;
    // 设备可以只在广播中提供名称或服务，先扫描再按二者筛选。
    timed(CONTROL_TIMEOUT, adapter.start_scan(ScanFilter::default()))
        .await
        .map_err(|_| BleIssue::Unavailable)?;
    let mut seen = HashSet::new();
    let deadline = Instant::now() + SCAN_FOR;
    while Instant::now() < deadline {
        match timeout_at(deadline, events.next()).await {
            Ok(Some(CentralEvent::DeviceDiscovered(id) | CentralEvent::DeviceUpdated(id)))
            | Ok(Some(
                CentralEvent::ServicesAdvertisement { id, .. }
                | CentralEvent::RssiUpdate { id, .. },
            )) => {
                seen.insert(id);
            }
            Ok(Some(_)) => {}
            _ => break,
        }
    }
    timed(CONTROL_TIMEOUT, adapter.stop_scan())
        .await
        .map_err(|_| BleIssue::Unavailable)?;

    timeout(CONTROL_TIMEOUT, async {
        let mut result = Vec::new();
        for peripheral in adapter.peripherals().await? {
            let id = peripheral.id();
            if seen.contains(&id)
                && let Some(info) = peripheral.properties().await?
                && let Some(device) = advertisement(id.to_string(), info)
            {
                result.push(device);
            }
        }
        Ok::<_, btleplug::Error>(result)
    })
    .await
    .map_err(|_| BleIssue::Unavailable)?
    .map_err(|_| BleIssue::Unavailable)
}

pub(super) async fn run(id: String, driver: Driver) {
    let Driver {
        requests,
        events,
        ready,
        stopping,
        finished: _finished,
    } = driver;
    let peer = match locate(&id).await {
        Ok(peer) if !*stopping.borrow() => peer,
        Ok(_) => return,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    let (adapter, peripheral) = peer;

    let central = match timed(CONTROL_TIMEOUT, adapter.events()).await {
        Ok(stream) => stream,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    let disconnected = central.filter(|event| {
        std::future::ready(match event {
            CentralEvent::DeviceDisconnected(lost) => *lost == peripheral.id(),
            CentralEvent::StateUpdate(CentralState::PoweredOff) => true,
            _ => false,
        })
    });
    tokio::pin!(disconnected);

    let mut stopping = stopping;
    let opened = select! {
        result = timeout(OPEN_TIMEOUT, open(&peripheral)) => {
            result.map_err(|_| "Timed out opening the BLE transport".to_owned()).and_then(|value| value)
        }
        _ = stopping.changed() => Err("The transport is closing".into()),
    };
    let gatt = match opened {
        Ok(value) => value,
        Err(error) => {
            let _ = timed(CONTROL_TIMEOUT, peripheral.disconnect()).await;
            let _ = ready.send(Err(error));
            return;
        }
    };
    let result = if ready.send(Ok(())).is_ok() {
        exchange(
            &peripheral,
            gatt,
            requests,
            &events,
            &mut stopping,
            disconnected.as_mut(),
        )
        .await
    } else {
        Ok(())
    };

    let _ = timeout(CONTROL_TIMEOUT, async {
        let _ = peripheral.disconnect().await;
        // CoreBluetooth 在发出中心断开事件前移除缓存。等待该事件再接受复连。
        if result.is_ok() && *stopping.borrow() {
            let _ = disconnected.as_mut().next().await;
        }
    })
    .await;
    if let Err(error) = result
        && !*stopping.borrow()
    {
        let _ = events.send(Event::Disconnect(error)).await;
    }
}

async fn locate(id: &str) -> Result<(&'static Adapter, Peripheral), String> {
    let adapter = adapter()
        .await
        .map_err(|issue| format!("Bluetooth unavailable: {issue:?}"))?;
    if let Some(device) = cached_device(adapter, id).await? {
        return Ok((adapter, device));
    }
    // 断开后后端可能没有缓存记录。重新扫描并只重取刚才选择的 ID。
    scan()
        .await
        .map_err(|issue| format!("BLE scan failed: {issue:?}"))?;
    cached_device(adapter, id)
        .await?
        .map(|device| (adapter, device))
        .ok_or_else(|| "BLE device is no longer available".to_owned())
}

async fn cached_device(adapter: &Adapter, id: &str) -> Result<Option<Peripheral>, String> {
    Ok(timed(CONTROL_TIMEOUT, adapter.peripherals())
        .await?
        .into_iter()
        .find(|peripheral| peripheral.id().to_string() == id))
}

type Notifications = Pin<Box<dyn Stream<Item = ValueNotification> + Send>>;

struct Gatt {
    characteristic: Characteristic,
    mode: WriteType,
    notifications: Notifications,
}

async fn open(peer: &Peripheral) -> Result<Gatt, String> {
    peer.connect().await.map_err(|error| error.to_string())?;
    peer.discover_services()
        .await
        .map_err(|error| error.to_string())?;
    let characteristic = peer
        .characteristics()
        .into_iter()
        .find(|item| {
            item.service_uuid == SERVICE
                && item.uuid == DATA
                && item.properties.contains(CharPropFlags::NOTIFY)
        })
        .ok_or_else(|| "BT578 FFE0/FFE1 notify characteristic is missing".to_owned())?;
    let mode = write_mode(characteristic.properties)
        .ok_or_else(|| "BT578 FFE1 cannot be written".to_owned())?;
    let notifications = peer
        .notifications()
        .await
        .map_err(|error| error.to_string())?;
    peer.subscribe(&characteristic)
        .await
        .map_err(|error| error.to_string())?;
    Ok(Gatt {
        characteristic,
        mode,
        notifications,
    })
}

fn write_mode(flags: CharPropFlags) -> Option<WriteType> {
    // 有响应写入逐片等待 GATT 确认，便于限制流量和定位失败的分片。
    if flags.contains(CharPropFlags::WRITE) {
        Some(WriteType::WithResponse)
    } else if flags.contains(CharPropFlags::WRITE_WITHOUT_RESPONSE) {
        Some(WriteType::WithoutResponse)
    } else {
        None
    }
}

async fn exchange(
    peer: &Peripheral,
    gatt: Gatt,
    mut requests: mpsc::Receiver<WriteRequest>,
    events: &mpsc::Sender<Event>,
    stopping: &mut watch::Receiver<bool>,
    mut disconnected: Pin<&mut impl Stream<Item = CentralEvent>>,
) -> Result<(), String> {
    let Gatt {
        characteristic,
        mode,
        mut notifications,
    } = gatt;
    loop {
        if *stopping.borrow() {
            return Ok(());
        }
        select! {
            biased;
            _ = stopping.changed() => return Ok(()),
            _ = disconnected.next() => return Err("BLE device disconnected".into()),
            notification = notifications.next() => {
                let notification = notification.ok_or("BLE notification stream closed")?;
                if notification.uuid == DATA && notification.service_uuid == SERVICE
                    && events.send(Event::Data(notification.value)).await.is_err()
                {
                    return Ok(());
                }
            }
            request = requests.recv() => {
                let Some(request) = request else { return Ok(()); };
                let result = timeout(WRITE_TIMEOUT, write_fragments(&request.bytes, |chunk| {
                    let characteristic = &characteristic;
                    async move {
                        peer.write(characteristic, chunk, mode).await.map_err(|error| error.to_string())
                    }
                })).await.map_err(|_| "Timed out writing to BLE".to_owned()).and_then(|value| value);
                if result.is_ok() && events.send(Event::Written(request.bytes)).await.is_err() {
                    return Ok(());
                }
                let _ = request.result.send(result.clone());
                result?;
            }
        }
    }
}

async fn write_fragments<'a, F>(
    bytes: &'a [u8],
    mut write: impl FnMut(&'a [u8]) -> F,
) -> Result<(), String>
where
    F: Future<Output = Result<(), String>>,
{
    for chunk in bytes.chunks(ATT_PAYLOAD) {
        write(chunk).await?;
    }
    Ok(())
}

async fn timed<T>(
    wait: Duration,
    operation: impl Future<Output = btleplug::Result<T>>,
) -> Result<T, String> {
    timeout(wait, operation)
        .await
        .map_err(|_| "BLE operation timed out".to_owned())?
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_the_advertised_name_or_service() {
        for (name, services, expected) in [
            (Some("bt578_ble_test"), vec![], Some(true)),
            (None, vec![SERVICE], Some(false)),
            (Some("BT578_SPP_test"), vec![], None),
        ] {
            let found = advertisement(
                "id".into(),
                PeripheralProperties {
                    advertisement_name: name.map(str::to_owned),
                    services,
                    ..Default::default()
                },
            );
            assert_eq!(found.map(|entry| entry.named_bt578), expected);
        }
    }

    #[test]
    fn chooses_a_mode_the_characteristic_supports() {
        let flag = CharPropFlags::WRITE_WITHOUT_RESPONSE;
        assert_eq!(
            write_mode(flag | CharPropFlags::WRITE),
            Some(WriteType::WithResponse)
        );
        assert_eq!(write_mode(flag), Some(WriteType::WithoutResponse));
        assert_eq!(write_mode(CharPropFlags::NOTIFY), None);
    }

    #[tokio::test]
    async fn writes_ordered_fragments_and_stops_at_the_first_failure() {
        let command = b"AT+NAMEabcdefghijklmnopqr\r\n";
        let mut seen = Vec::new();
        write_fragments(command, |chunk| {
            seen.push(chunk.to_vec());
            std::future::ready(Ok(()))
        })
        .await
        .unwrap();
        assert_eq!(seen.iter().map(Vec::len).collect::<Vec<_>>(), [20, 7]);
        assert_eq!(seen.concat(), command);

        let mut calls = 0;
        let result = write_fragments(command, |_| {
            calls += 1;
            std::future::ready(Err("first write failed".into()))
        })
        .await;
        assert_eq!(result, Err("first write failed".into()));
        assert_eq!(calls, 1);
    }
}
