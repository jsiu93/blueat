// [INPUT]: macOS 宿主的用途声明与 CoreBluetooth 授权状态。
// [OUTPUT]: 创建蓝牙管理器前的访问检查。
// [POS]: macOS BLE 安全边界。系统授权交给 CoreBluetooth。
// [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md

use objc2_core_bluetooth::{CBManager, CBManagerAuthorization};
use objc2_foundation::{NSBundle, NSString};

use crate::ble::BleIssue;

pub(super) fn check_access() -> Result<(), BleIssue> {
    // NSH macOS 目标的最低系统版本高于此公开 CoreBluetooth API 的引入版本。
    let authorization = unsafe { CBManager::authorization_class() };
    if matches!(
        authorization,
        CBManagerAuthorization::Denied | CBManagerAuthorization::Restricted
    ) {
        return Err(BleIssue::Permission);
    }
    let key = NSString::from_str("NSBluetoothAlwaysUsageDescription");
    if NSBundle::mainBundle()
        .objectForInfoDictionaryKey(&key)
        .is_none()
    {
        return Err(BleIssue::MissingUsageDescription);
    }
    Ok(())
}
