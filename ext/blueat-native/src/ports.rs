/*
 * [INPUT]: serialport 枚举的设备路径与物理类型。
 * [OUTPUT]: PortKind 与供 devices 合并的串口记录。
 * [POS]: 串口扫描边界。筛选平台设备节点并补充蓝牙类型。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

use nsh_core::prelude::*;
use serialport::{SerialPortInfo, SerialPortType};
use std::collections::HashSet;

/// 操作系统标记的串口类型。
#[derive(Clone, Copy, PropEnum)]
pub enum PortKind {
    /// 蓝牙虚拟串口。
    Bluetooth,
    /// USB 串口。
    Usb,
    /// PCI 串口。
    Pci,
    /// 系统未标记物理类型。
    Unknown,
}

/// 一条可供用户选择的串口记录。
pub(super) struct PortInfo {
    /// 系统设备路径。
    pub path: String,
    /// 系统设备类型。
    pub kind: PortKind,
    /// 设备路径或描述包含 BT578 的 SPP 广播名称前缀。
    pub bt578: bool,
}

#[cfg(any(target_os = "macos", test))]
fn macos_ports(entries: &mut Vec<PortInfo>) {
    entries.retain_mut(|port| {
        let Some(callout) = port.path.strip_prefix("/dev/cu.") else {
            return false;
        };
        if callout.starts_with("Bluetooth-") {
            port.kind = PortKind::Bluetooth;
        } else if matches!(port.kind, PortKind::Pci) {
            // serialport 在 macOS 把 IOKit 未识别的服务归为 PCI。
            port.kind = PortKind::Unknown;
        }
        true
    });
}

#[cfg(target_os = "linux")]
fn linux_serial(path: &str) -> bool {
    path.starts_with("/dev/tty") || path.starts_with("/dev/rfcomm")
}

#[cfg(target_os = "windows")]
fn com_number(path: &str) -> Option<u32> {
    let suffix = path.strip_prefix("COM")?;
    if suffix.is_empty() || !suffix.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    suffix.parse().ok()
}

fn bt578_name(name: &str) -> bool {
    name.to_ascii_uppercase().contains("BT578_SPP")
}

fn port_list(ports: Vec<SerialPortInfo>) -> Vec<PortInfo> {
    let mut seen = HashSet::new();
    ports
        .into_iter()
        .filter(|port| seen.insert(port.port_name.clone()))
        .map(|port| {
            let bt578 = bt578_name(&port.port_name);
            let kind = match port.port_type {
                _ if bt578 => PortKind::Bluetooth,
                SerialPortType::UsbPort(_) => PortKind::Usb,
                SerialPortType::PciPort => PortKind::Pci,
                SerialPortType::BluetoothPort => PortKind::Bluetooth,
                SerialPortType::Unknown => PortKind::Unknown,
            };
            PortInfo {
                path: port.port_name,
                kind,
                bt578,
            }
        })
        .collect()
}

pub(super) fn list() -> Result<Vec<PortInfo>, String> {
    let ports = serialport::available_ports().map_err(|error| error.to_string())?;
    let mut entries = port_list(ports);

    #[cfg(target_os = "macos")]
    macos_ports(&mut entries);

    #[cfg(target_os = "linux")]
    {
        entries.retain(|port| linux_serial(&port.path));
        for entry in &mut entries {
            if entry.path.starts_with("/dev/rfcomm") {
                entry.kind = PortKind::Bluetooth;
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        let bluetooth = crate::windows_ports::bluetooth_descriptions();
        entries.retain_mut(|port| {
            port.path.make_ascii_uppercase();
            if let Some(description) = bluetooth.get(&port.path) {
                port.kind = PortKind::Bluetooth;
                port.bt578 |= bt578_name(description);
            }
            com_number(&port.path).is_some()
        });
    }

    sort_ports(&mut entries);
    Ok(entries)
}

fn sort_ports(entries: &mut [PortInfo]) {
    entries.sort_by(|a, b| {
        let by_name = || {
            #[cfg(target_os = "windows")]
            return com_number(&a.path).cmp(&com_number(&b.path));
            #[cfg(not(target_os = "windows"))]
            return a.path.cmp(&b.path);
        };
        b.bt578.cmp(&a.bt578).then_with(by_name)
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_callouts_and_marks_bt578_without_driver_metadata() {
        let paths = [
            "/dev/tty.bt578_spp_A12B",
            "/dev/cu.Bluetooth-Incoming-Port",
            "/dev/tty.usb",
            "/dev/cu.bt578_spp_A12B",
            "/dev/cu.bt578_spp_A12B",
        ];
        let ports = paths
            .into_iter()
            .map(|path| SerialPortInfo {
                port_name: path.into(),
                port_type: SerialPortType::PciPort,
            })
            .collect();

        let mut entries = port_list(ports);
        macos_ports(&mut entries);
        sort_ports(&mut entries);
        let paths: Vec<_> = entries.iter().map(|entry| entry.path.as_str()).collect();
        assert_eq!(
            paths,
            ["/dev/cu.bt578_spp_A12B", "/dev/cu.Bluetooth-Incoming-Port"]
        );
        assert!(entries[0].bt578);
        assert!(matches!(entries[0].kind, PortKind::Bluetooth));
        assert!(matches!(entries[1].kind, PortKind::Bluetooth));
    }
}
