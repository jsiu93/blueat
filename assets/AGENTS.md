# assets/

> L2 | 父级 [AGENTS.md](../AGENTS.md)

- `Geist-Variable.ttf` 提供桌面界面字体。
- `GeistMono-Variable.ttf` 提供路径、指令和日志字体。
- `Geist-LICENSE.txt` 保留随字体发布的授权条款。
- `chevron-down.svg` 提供选框箭头图标。
- `Reicon-LICENSE.txt` 保留 Reicon 图标授权条款。
- `icon-source.png` 是 imagegen 生成的应用图标母版，1254 像素，带浅灰底。只作 `scripts/build-icons.py` 的输入。
- `icon-macos.png` 是 macOS 应用图标。1024 画布透明，n=5 超椭圆主体 824 像素居中，阴影烘焙在内。
- `icon-windows.png` 是 Windows 应用图标。1024 画布透明，主体 960 像素无阴影，线条加粗以适配 16～64 像素。
- 两张应用图标由 `scripts/build-icons.py` 生成，禁止手改。`nsh.json` 的 `icon` 按平台引用它们，NSH 打包时转成 icns 与 ico。
- `screenshot-light.png` 与 `screenshot-dark.png` 是 README 的明暗截图，2400×1520。由 NSH 原生测试驱动对 `src/config-ui.test-app.tsx` 的演示替身截取，设备与日志均为演示值。界面变更后重新截取。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
