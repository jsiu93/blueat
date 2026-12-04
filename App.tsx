/**
 * [INPUT]: NSH 桌面窗口与翻译字典、BlueAT 终端页和本地字体。
 * [OUTPUT]: 以系统标题栏挂载 BlueAT 的桌面入口。
 * [POS]: 应用组合根。窗口持有终端与传输会话。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { mount } from "nsh";
import { Application, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import { Terminal } from "./src/Terminal";
import "./assets/Geist-Variable.ttf";
import "./assets/GeistMono-Variable.ttf";

Application.setQuitMode("lastWindowClosed");

mount(() => (
  <Window id="main" title={t("title")} defaultSize={{ width: 780, height: 510 }} minSize={{ width: 600, height: 360 }}>
    <Terminal />
  </Window>
));
