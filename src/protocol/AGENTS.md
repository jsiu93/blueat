# src/protocol/

> L2 | 父级 [src/AGENTS.md](../AGENTS.md)

- `bt578.commands.ts` 拥有指令参数和校验规则，并定义固定帧参数和握手顺序。
- `bt578.config.ts` 将六项查询回复解码为配置快照，从类型化值生成设置指令。
- `bt578.ts` 装帧、识别重启指令，并匹配单条指令的回复。
- `bt578.test.ts` 验证装帧、指令副作用、分段、断开和超时。

[PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
