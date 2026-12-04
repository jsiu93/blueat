/*
 * [INPUT]: Windows SetupAPI 的蓝牙 PnP 设备及 PortName 属性。
 * [OUTPUT]: COM 端口对应的蓝牙设备描述。
 * [POS]: Windows 枚举补充。serialport 给出 COM 列表，PnP 补充类型与名称。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

use std::{collections::HashMap, mem::size_of, ptr};
use windows_sys::Win32::{
    Devices::DeviceAndDriverInstallation::{
        DICS_FLAG_GLOBAL, DIGCF_ALLCLASSES, DIGCF_PRESENT, DIREG_DEV, HDEVINFO, SP_DEVINFO_DATA,
        SPDRP_DEVICEDESC, SPDRP_FRIENDLYNAME, SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInfo,
        SetupDiGetClassDevsW, SetupDiGetDeviceRegistryPropertyW, SetupDiOpenDevRegKey,
    },
    Foundation::INVALID_HANDLE_VALUE,
    System::Registry::{KEY_QUERY_VALUE, REG_SZ, RegCloseKey, RegQueryValueExW},
};

struct DeviceSet(HDEVINFO);

impl Drop for DeviceSet {
    fn drop(&mut self) {
        // DeviceSet 只持有 SetupAPI 返回的有效句柄。
        unsafe { SetupDiDestroyDeviceInfoList(self.0) };
    }
}

pub(super) fn bluetooth_descriptions() -> HashMap<String, String> {
    // 枚举当前蓝牙 PnP 设备。只有带 PortName 的项目能匹配 COM 列表。
    let raw = unsafe {
        SetupDiGetClassDevsW(
            ptr::null(),
            windows_sys::w!("BTHENUM"),
            ptr::null_mut(),
            DIGCF_ALLCLASSES | DIGCF_PRESENT,
        )
    };
    if raw == INVALID_HANDLE_VALUE as HDEVINFO {
        return HashMap::new();
    }
    let devices = DeviceSet(raw);
    let mut descriptions = HashMap::new();
    for index in 0.. {
        let mut device = SP_DEVINFO_DATA {
            cbSize: size_of::<SP_DEVINFO_DATA>() as u32,
            ..Default::default()
        };
        // 输出结构的大小及可写范围与 Win32 ABI 一致。
        if unsafe { SetupDiEnumDeviceInfo(devices.0, index, &mut device) } == 0 {
            break;
        }
        if let Some(port) = port_name(&devices, &device) {
            let description = description(&devices, &device, SPDRP_FRIENDLYNAME)
                .or_else(|| description(&devices, &device, SPDRP_DEVICEDESC))
                .unwrap_or_default();
            descriptions.insert(port.to_ascii_uppercase(), description);
        }
    }
    descriptions
}

fn port_name(devices: &DeviceSet, device: &SP_DEVINFO_DATA) -> Option<String> {
    // 只读设备硬件键。释放句柄前把 PortName 复制到本地缓冲区。
    let key = unsafe {
        SetupDiOpenDevRegKey(
            devices.0,
            device,
            DICS_FLAG_GLOBAL,
            0,
            DIREG_DEV,
            KEY_QUERY_VALUE,
        )
    };
    if key == INVALID_HANDLE_VALUE {
        return None;
    }
    let mut buffer = [0u16; 64];
    let mut bytes = size_of::<[u16; 64]>() as u32;
    let mut kind = 0;
    let status = unsafe {
        let status = RegQueryValueExW(
            key,
            windows_sys::w!("PortName"),
            ptr::null(),
            &mut kind,
            buffer.as_mut_ptr().cast(),
            &mut bytes,
        );
        RegCloseKey(key);
        status
    };
    (status == 0 && kind == REG_SZ).then(|| utf16_string(&buffer))
}

fn description(devices: &DeviceSet, device: &SP_DEVINFO_DATA, property: u32) -> Option<String> {
    let mut buffer = [0u16; 512];
    // 属性以 UTF-16 写入缓冲区，长度参数使用字节。
    let found = unsafe {
        SetupDiGetDeviceRegistryPropertyW(
            devices.0,
            device,
            property,
            ptr::null_mut(),
            buffer.as_mut_ptr().cast(),
            size_of::<[u16; 512]>() as u32,
            ptr::null_mut(),
        )
    };
    (found != 0).then(|| utf16_string(&buffer))
}

fn utf16_string(buffer: &[u16]) -> String {
    let length = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..length])
}
