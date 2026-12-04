# src/

> L2 | 父级 [AGENTS.md](../AGENTS.md)

- `Terminal.tsx` 展示设备分组、连接与重启状态、地址和收发日志。
- `terminal-session.ts` 拥有传输和配置快照。串行应用差异，重启后按原设备 ID 复连并读取快照。
- `terminal-session.test.ts` 验证两条握手路径、串口回退和断开。
- `terminal-session.test-app.tsx` 以可控传输事件驱动终端会话。
- `terminal-config.test.ts` 验证部分失败、配置应用顺序和复连退避。
- `terminal-config.test-app.tsx` 以可控 BT578 应答驱动配置会话。
- [`protocol/`](protocol/AGENTS.md) 定义 BT578 指令和回复判定。
- [`locales/`](locales/AGENTS.md) 恢复、切换及保存界面语言偏好。
- [`ui/`](ui/AGENTS.md) 定义应用的控件、状态反馈和日志表面。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
