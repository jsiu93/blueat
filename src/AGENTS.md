# src/

> L2 | 父级 [AGENTS.md](../AGENTS.md)

- `Terminal.tsx` 组合顶部连接栏、响应式双栏参数与收发日志工作区及按意图显示的清空日志操作。
- `ConfigPanel.tsx` 呈现 BT578 参数配置表单、就地应用结果反馈与重启确认流程。
- `config-form.ts` 管理参数草稿、即时输入校验、差异计算及快照同步逻辑。
- `config-form.test.ts` 验证差异判定、名称/PIN 校验和字段结果优先级。
- `config-ui.test.ts` 端到端验证表单交互、逐项反馈、重启确认、意图清空与响应式布局。
- `config-ui.test-app.tsx` 以可控 BT578 传输驱动真实工作区组件。
- `terminal-session.ts` 拥有传输和配置快照。串行应用差异，重启后按原设备 ID 复连并读取快照。
- `terminal-session.test.ts` 验证两条握手路径、串口回退和断开。
- `terminal-session.test-app.tsx` 以可控传输事件驱动终端会话。
- `terminal-config.test.ts` 验证部分失败、配置应用顺序和复连退避。
- `terminal-config.test-app.tsx` 以可控 BT578 应答驱动配置会话。
- [`protocol/`](protocol/AGENTS.md) 定义 BT578 指令和回复判定。
- [`locales/`](locales/AGENTS.md) 恢复、切换及保存界面语言偏好。
- [`ui/`](ui/AGENTS.md) 定义应用的控件、表单排版、弹窗、状态反馈和日志表面。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
