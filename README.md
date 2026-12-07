# BlueAT

BlueAT 是水木行 BT578 V3 的桌面调试工具。通过 BLE 或串口发送 AT 指令并查看收发字节。

## 启动

需要 NSH 0.8.0 与 Rust 1.97.0。rustup 读取 `rust-toolchain.toml` 安装项目指定的工具链。macOS 构建需要 Xcode 命令行工具。

在 macOS 开发时，从项目根目录运行以下命令。

~~~sh
scripts/dev-macos.sh
~~~

脚本构建并临时签名 `.nsh/dev-macos/debug/BlueAT Dev.app`。开发包声明蓝牙用途。首次扫描时按 macOS 提示授权。NSH 热更新 TSX，并在 Rust 模块变更后重新构建。手动重建时按 Ctrl+C，然后再次运行 `scripts/dev-macos.sh`。

要打包 macOS 应用或在 Windows 开发，运行对应命令。

~~~sh
nsh package --target macos
open .nsh/out/BlueAT.app
# Windows 环境
nsh dev --target windows
~~~

## 测试适配器

1. 给 BT578 上电。打开 BlueAT，选择 BLE 分组中的 `BT578_BLE_*`。
2. 点「连接」。BlueAT 发送 `AT+LADDR`，收到地址后显示「已连接」。
3. 点「测试 AT」重新查询地址。在输入框输入 `AT+BAUD` 或 `AT+NAME`，按 Return 查询。

使用串口时从串口分组选择端口。配对 Windows SPP 后，选择系统标为「传出」的 COM 口。串口以 9600、8N1、无流控打开，先发 `AT`。超时后改发 `AT+LADDR`。连续超时会释放端口。

日志按传输的读写块显示。`\r`、`\n` 和 `\xNN` 表示线上控制字节。

## 本地检查

~~~sh
nsh check
nsh test
cargo test --manifest-path ext/blueat-native/Cargo.toml
nsh build
~~~

Linux 构建需要 D-Bus 的开发库与 `pkg-config`。运行 BLE 需要 BlueZ。

带蓝牙权限的原生测试通过标准输入读取 NSH 测试步骤。将 `steps.js` 换成实际步骤文件。用第一条命令驱动已打开的签名开发窗口，用第二条命令启动独立的签名测试窗口。

~~~sh
nsh test App.tsx --attach < steps.js
scripts/dev-macos.sh test App.tsx < steps.js
~~~

开发中复现的上游问题记录在 [docs/upstream-notes.md](docs/upstream-notes.md)。

## 发布

1. 按 semver 提高 `nsh.json` 的 `version`，`build` 加 1。
2. 打包两个平台，并把 `.app` 压成 zip。
   ~~~sh
   nsh package --target macos
   ditto -c -k --keepParent .nsh/out/BlueAT.app BlueAT-<版本>-macos.zip
   # Windows 环境
   nsh package --target windows
   ~~~
3. 打 tag `v<版本>` 并推送，然后用 `gh release create v<版本> <zip 文件>` 上传。

macOS 包使用临时签名。其他 Mac 首次打开时右键选择「打开」。Windows 包没有签名，SmartScreen 会提示。

## 贡献

每个目录的 `AGENTS.md` 说明目录职责和成员文件。每个源文件头部用 `[INPUT]`、`[OUTPUT]`、`[POS]` 说明依赖、导出和定位。修改代码后，同步更新文件头部和所在目录的 `AGENTS.md`。新增目录时，为它创建 `AGENTS.md`。

## 许可

[MIT](LICENSE)。`assets/` 中的 Geist 字体和 Reicon 图标遵循各自的授权文件。
