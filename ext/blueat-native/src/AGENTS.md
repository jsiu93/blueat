# ext/blueat-native/src/

> L2 | 父级 [ext/blueat-native/AGENTS.md](../AGENTS.md)

- `lib.rs` 注册设备扫描与会话接口，在 NSH 引擎线程投递事件。
- `devices.rs` 合并独立扫描结果，以传输前缀区分平台设备标识。
- `transport.rs` 给两个驱动提供共用的启停、写入和事件通道。
- `ble.rs` 复用中心适配器，重扫失效的设备缓存并顺序写入 FFE1。
- `macos_ble.rs` 在创建中心适配器前核对用途声明和权限。
- `serial.rs` 在后台线程独占串口，按顺序投递收发和断开事件。
- `ports.rs` 枚举串口，筛选 macOS 拨出节点、Windows COM 和 Linux 串口节点。
- `windows_ports.rs` 读取 Windows 蓝牙设备的 COM 编号和设备描述。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
