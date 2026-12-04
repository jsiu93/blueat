/**
 * [INPUT]: NSH 系统语言、Storage 和两份界面语料。
 * [OUTPUT]: 会话级消息访问器和语言切换动作。
 * [POS]: 负责语言偏好。异步恢复期间保留用户的最新选择。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { cleanup, effect, locale, localeSettings, signal, Storage } from "nsh";
import { en } from "./en";
import { zhCN } from "./zh-CN";

const STORAGE_KEY = "blueat.language";
type Language = "zh-CN" | "en";

export function createLanguage() {
  const systemLanguage = localeSettings().languages[0] ?? locale();
  let confirmed: Language = /^zh(?:[-_]|$)/i.test(systemLanguage) ? "zh-CN" : "en";
  const language = signal(confirmed);
  const saveFailed = signal(false);
  let revision = 0;
  let disposed = false;

  effect(() => {
    void Storage.getItem(STORAGE_KEY).then((saved) => {
      if (disposed || (saved !== "en" && saved !== "zh-CN")) return;
      confirmed = saved;
      if (revision === 0) language.set(saved);
    }).catch(() => {
      // 读取失败时继续使用系统语言。
    });
  });
  cleanup(() => { disposed = true; });

  async function toggle() {
    const next: Language = language() === "en" ? "zh-CN" : "en";
    const save = ++revision;
    language.set(next);
    saveFailed.set(false);
    try {
      await Storage.setItem(STORAGE_KEY, next);
      confirmed = next;
    } catch {
      if (disposed || save !== revision) return;
      language.set(confirmed);
      saveFailed.set(true);
    }
  }

  return { messages: () => language() === "zh-CN" ? zhCN : en, toggle, saveFailed: () => saveFailed() };
}
