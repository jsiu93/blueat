/**
 * [INPUT]: NSH Base 的 AlertDialog。
 * [OUTPUT]: 二次确认异步对话框封装 confirmAction。
 * [POS]: ui 的确认弹窗入口。业务页面通过此函数唤起原生确认框，不直接依赖 nsh/base。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { AlertDialog } from "nsh/base";

export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
};

export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const { action } = await AlertDialog.show({
    title: options.title,
    description: options.description,
    closeOnEscape: true,
    actions: [
      { id: "cancel", label: options.cancelLabel, role: "cancel" },
      { id: "confirm", label: options.confirmLabel, role: options.destructive ? "destructive" : "default" },
    ],
  });
  return action === "confirm";
}
