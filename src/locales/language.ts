/**
 * [INPUT]: 系统首选语言、NSH setLocale 与 Storage。
 * [OUTPUT]: 语言切换动作与保存失败状态。
 * [POS]: 持久化本地化偏好。异步恢复期间保留用户的最新选择。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { cleanup, effect, locale, localeSettings, signal, Storage } from "nsh";
import { setLocale } from "nsh/i18n";

const STORAGE_KEY = "blueat.language";
type Language = "zh-CN" | "en";

export function createLanguage() {
  const systemLanguage = localeSettings().languages[0] ?? locale();
  let confirmed: Language = /^zh(?:[-_]|$)/i.test(systemLanguage) ? "zh-CN" : "en";
  let language = confirmed;
  const saveFailed = signal(false);
  let revision = 0;
  let disposed = false;
  setLocale(language);

  function show(next: Language) {
    language = next;
    setLocale(next);
  }

  effect(() => {
    void Storage.getItem(STORAGE_KEY).then((saved) => {
      if (disposed || (saved !== "en" && saved !== "zh-CN")) return;
      confirmed = saved;
      if (revision === 0) show(saved);
    }).catch(() => {
      // 读取失败时继续使用系统语言。
    });
  });
  cleanup(() => { disposed = true; });

  async function toggle() {
    const next: Language = language === "en" ? "zh-CN" : "en";
    const save = ++revision;
    show(next);
    saveFailed.set(false);
    try {
      await Storage.setItem(STORAGE_KEY, next);
      confirmed = next;
    } catch {
      if (disposed || save !== revision) return;
      show(confirmed);
      saveFailed.set(true);
    }
  }

  return { toggle, saveFailed: () => saveFailed() };
}
