# BlueAT

BlueAT 是水木行 BT578 V3 的桌面调试工具。它通过 BLE 或串口发送 AT 指令并显示收发字节。

A desktop AT-command debugger for the BT578 V3 Bluetooth serial adapter, over BLE and serial.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshot-light.png">
  <img src="assets/screenshot-light.png" alt="BlueAT 主窗口：顶部连接栏选择 BT578 设备，左侧为参数配置表单，右侧为 AT 收发日志与指令输入框">
</picture>

## 功能

- 一个设备列表同时列出 BLE 设备和串口。设备回复 AT 指令后，BlueAT 才显示「已连接」。
- 日志按读写块显示收发数据，并用转义序列标出控制字节。手动发送的指令自动补 `\r\n`。
- 参数表单读取并修改波特率、校验位、SPP 名称、BLE 名称和 PIN。BlueAT 逐项应用改动，并在对应字段下方显示结果。
- 重启适配器后，BlueAT 按原设备重新连接，并读取最新参数。
- 界面提供中文和英文，并保存语言选择。明暗主题跟随系统外观。

## 安装

从 [Releases](https://github.com/jsiu93/blueat/releases) 下载 zip。当前版本只提供 macOS 包。

macOS 包使用临时签名。首次打开时，右键点按应用并选择「打开」。

Windows 包在后续版本提供。Windows 包没有签名。SmartScreen 提示时，选择「仍要运行」。

## 使用

### 通过 BLE 连接

1. 给 BT578 上电。打开 BlueAT，选择 BLE 分组中的 `BT578_BLE_*`。
2. 点「连接」。BlueAT 发送 `AT+LADDR`，收到地址后显示「已连接」。
3. 点「测试 AT」重新查询地址。在输入框输入 `AT+BAUD` 或 `AT+NAME`，按 Return 查询。

### 通过串口连接

1. 从串口分组选择端口。配对 Windows SPP 后，选择系统标为「传出」的 COM 口。
2. 点「连接」。BlueAT 以 9600、8N1、无流控打开串口，先发 `AT`。
3. `AT` 超时后，BlueAT 改发 `AT+LADDR`。连续超时会释放端口。

### 读日志

日志按传输的读写块显示。`\r`、`\n` 和 `\xNN` 表示线上控制字节。

## 开发

### 环境

- [NSH](https://nsh.dev) 0.8.0。
- Rust 1.97.0。rustup 读取 `rust-toolchain.toml`，安装项目指定的工具链。
- macOS 构建需要 Xcode 命令行工具。
- Linux 构建需要 D-Bus 的开发库与 `pkg-config`。运行 BLE 需要 BlueZ。

### 启动

在 macOS 开发时，从项目根目录运行以下命令。

~~~sh
scripts/dev-macos.sh
~~~

脚本构建并临时签名 `.nsh/dev-macos/debug/BlueAT Dev.app`。开发包声明蓝牙用途。首次扫描时，按 macOS 提示授权。NSH 热更新 TSX，并在 Rust 模块变更后重新构建。手动重建时，按 Ctrl+C，然后再次运行 `scripts/dev-macos.sh`。

要打包 macOS 应用或在 Windows 开发，运行对应命令。

~~~sh
nsh package --target macos
open .nsh/out/BlueAT.app
# Windows 环境
nsh dev --target windows
~~~

### 检查

~~~sh
nsh check
nsh test
cargo test --manifest-path ext/blueat-native/Cargo.toml
nsh build
~~~

带蓝牙权限的原生测试通过标准输入读取 NSH 测试步骤。将 `steps.js` 换成实际步骤文件。第一条命令驱动已打开的签名开发窗口。第二条命令启动独立的签名测试窗口。

~~~sh
nsh test App.tsx --attach < steps.js
scripts/dev-macos.sh test App.tsx < steps.js
~~~

## 贡献

每个目录的 `AGENTS.md` 说明目录职责和成员文件。每个源文件头部用 `[INPUT]`、`[OUTPUT]`、`[POS]` 说明依赖、导出和定位。修改代码后，同步更新文件头部和所在目录的 `AGENTS.md`。新增目录时，为它创建 `AGENTS.md`。

## 许可

[MIT](LICENSE)。`assets/` 中的 Geist 字体和 Reicon 图标遵循各自的授权文件。
