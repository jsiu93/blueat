// [INPUT]: BLE 广播记录、系统串口枚举及 NSH 后台执行器。
// [OUTPUT]: 设备扫描结果、稳定 ID 和对应的传输目标。
// [POS]: 合并两类扫描，单侧故障时保留另一侧的设备列表。
// [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

use nsh_core::prelude::*;

use crate::{
    ble::{self, BleIssue},
    ports::{self, PortKind},
    transport::Target,
};

/// 设备使用的传输。
#[derive(Clone, Copy, PropEnum)]
pub enum DeviceKind {
    /// 蓝牙低功耗。
    Ble,
    /// 系统串口。
    Serial,
}

impl DeviceKind {
    fn prefix(self) -> &'static str {
        match self {
            Self::Ble => "ble:",
            Self::Serial => "serial:",
        }
    }

    pub(super) fn target(self, id: &str, baud: Option<u32>) -> Result<Target, String> {
        let endpoint = id
            .strip_prefix(self.prefix())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "Device ID does not match its transport".to_owned())?;
        Ok(match self {
            Self::Ble => Target::Ble(endpoint.to_owned()),
            Self::Serial => Target::Serial {
                path: endpoint.to_owned(),
                baud,
            },
        })
    }
}

/// 一条可选择的 BLE 或串口设备记录。
#[derive(JsObject)]
pub struct DeviceInfo {
    /// 设备使用的传输。
    kind: DeviceKind,
    /// 带传输前缀的平台设备标识。
    id: String,
    /// 广播名、外设标识或串口路径。
    name: String,
    /// 蓝牙广播信号强度，单位 dBm。
    rssi: Option<i16>,
    /// 串口设备类型。
    port_kind: Option<PortKind>,
    /// 设备名与 BT578 的广播名匹配。
    bt578: bool,
}

/// 单次扫描的设备和各传输的可用性。
#[derive(JsObject)]
pub struct DeviceScan {
    /// BLE 设备在前，串口设备在后。
    devices: Vec<DeviceInfo>,
    /// 蓝牙扫描失败的原因。
    ble_issue: Option<BleIssue>,
    /// 是否无法枚举系统串口。
    serial_unavailable: bool,
}

pub(super) async fn scan() -> DeviceScan {
    let bluetooth = background(ble::scan());
    let serial = blocking(ports::list);
    let mut devices = Vec::new();
    let ble_issue = match bluetooth.await {
        Ok(Ok(entries)) => {
            devices.extend(entries.into_iter().map(|ad| DeviceInfo {
                kind: DeviceKind::Ble,
                id: format!("{}{}", DeviceKind::Ble.prefix(), ad.id),
                name: ad.name,
                rssi: ad.rssi,
                port_kind: None,
                bt578: ad.named_bt578,
            }));
            devices.sort_by(|a, b| {
                b.bt578
                    .cmp(&a.bt578)
                    .then_with(|| a.name.cmp(&b.name))
                    .then_with(|| a.id.cmp(&b.id))
            });
            None
        }
        Ok(Err(issue)) => Some(issue),
        Err(_) => Some(BleIssue::Unavailable),
    };
    let serial_unavailable = match serial.await {
        Ok(Ok(entries)) => {
            devices.extend(entries.into_iter().map(|port| DeviceInfo {
                kind: DeviceKind::Serial,
                id: format!("{}{}", DeviceKind::Serial.prefix(), port.path),
                name: port.path,
                rssi: None,
                port_kind: Some(port.kind),
                bt578: port.bt578,
            }));
            false
        }
        _ => true,
    };
    DeviceScan {
        devices,
        ble_issue,
        serial_unavailable,
    }
}
