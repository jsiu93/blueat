# scripts/

> L2 | 父级 [AGENTS.md](../AGENTS.md)

- `dev-macos.sh` 启动 macOS 开发或原生测试，配置独立的启动器目录。
- `dev-macos-cargo.sh` 接管 NSH 生成的宿主构建，签名 AppKit 包并放置启动器。
- `dev-macos-launcher.rs` 原样转交 NSH 的参数与进程句柄。
- `dev-macos.Info.plist` 声明开发包身份和蓝牙用途。
- `build-icons.py` 从 `assets/icon-source.png` 生成两平台应用图标，预览写到被忽略的 `.nsh/`，用 `uv run --no-project --script` 运行。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
