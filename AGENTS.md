# BlueAT · BT578 V3 调试台

NSH 0.8.0 + TSX + NSH Tailwind + Rust 1.97.0 + btleplug 0.13.5 + serialport 4.10.1

## 入口与目录

- `App.tsx` 挂载桌面窗口。`App.test.tsx` 验证界面入口。
- [`src/`](src/AGENTS.md) 拥有指令事务、配置快照、参数配置界面、复连和语言选择。
- [`locales/`](locales/AGENTS.md) 提供 NSH 的中英文界面字典。
- [`ext/`](ext/AGENTS.md) 拥有 BLE 与串口扫描、传输和后台事件。
- [`scripts/`](scripts/AGENTS.md) 构建、签名并启动 macOS 开发宿主，生成应用图标。
- [`assets/`](assets/AGENTS.md) 保存本地字体、界面图标、应用图标及授权信息。
- [`docs/`](docs/AGENTS.md) 收录开发中复现的上游问题。

## 配置

- `nsh.json` 声明桌面身份、按平台的应用图标、主题、macOS 蓝牙用途及本地 nshm。
- `nsh.lock` 固定本地 nshm 的模块名和路径。
- `rust-toolchain.toml` 固定满足 NSH 最低要求的 Rust 版本。
- `theme.json` 定义明暗主题词元。`DESIGN.md` 定义控件、布局和动效。
- `tsconfig.json` 继承 NSH 生成的配置。`.nsh/types/` 含 nshm 和翻译声明。
- `README.md` 记录开发入口、真机测试、发布步骤和贡献约定。
- `LICENSE` 以 MIT 授权项目代码。`assets/` 的第三方资源另附授权。
- `.gitignore` 排除构建产物和本地交接档案 `.handoff/`。
