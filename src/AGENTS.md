# src/

> L2 | 父级 [AGENTS.md](../AGENTS.md)

- `Terminal.tsx` 组合顶部连接栏、响应式双栏/单滚动区工作区、日志滚动锚点与键盘焦点回收。
- `ConfigPanel.tsx` 呈现 BT578 参数配置表单、实体串口门控提示、读屏关联、就地结果与重启确认。
- `config-form.ts` 按设备隔离参数草稿与逐项应用结果，处理快照合并、实体串口门控与阻塞待提交判定。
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
