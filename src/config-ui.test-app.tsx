/**
 * [INPUT]: 完整工作区组件 TerminalWorkspace、真实终端会话、本地字体与可控 BT578 传输替身。
 * [OUTPUT]: 供界面集成测试与脱敏截图驱动的真实 BlueAT 桌面工作区。
 * [POS]: 界面集成测试宿主。通过 host 事件与无界面快捷键注入故障，不向页面添加多余控件。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { host, keymap, mount } from "nsh";
import type { TransportEvent } from "blueat-native";
import "../assets/Geist-Variable.ttf";
import "../assets/GeistMono-Variable.ttf";
import { TerminalWorkspace } from "./Terminal";
import { createTerminalSession } from "./terminal-session";

type Scenario = {
  rejectPin?: boolean;
  timeoutPin?: boolean;
  timeoutParityWrite?: boolean;
  failParityReadback?: boolean;
  failAddressRead?: boolean;
  setDeviceBaud?: string;
  emitDisconnect?: boolean;
  seedLog?: number;
};

function ConfigUiFixture() {
  const values = new Map([
    ["BAUD", "8"],
    ["UARTMODE", "0,0"],
    ["NAME", "BT578_SPP_DEMO"],
    ["NAMB", "BT578_BLE_DEMO"],
    ["PIN", "0000"],
    ["LADDR", "7BB70E0402DA"],
  ]);
  let rejectPin = false;
  let timeoutPin = false;
  let timeoutParityWrite = false;
  let failParityReadback = false;
  let failAddressRead = false;
  let activeEmit: ((event: TransportEvent) => void) | undefined;
  let handshakeCompleted = false;

  const applyScenario = (patch: Scenario) => {
    if (patch.rejectPin !== undefined) rejectPin = patch.rejectPin;
    if (patch.timeoutPin !== undefined) timeoutPin = patch.timeoutPin;
    if (patch.timeoutParityWrite !== undefined) timeoutParityWrite = patch.timeoutParityWrite;
    if (patch.failParityReadback !== undefined) failParityReadback = patch.failParityReadback;
    if (patch.failAddressRead !== undefined) failAddressRead = patch.failAddressRead;
    if (patch.setDeviceBaud !== undefined) values.set("BAUD", patch.setDeviceBaud);
    if (patch.emitDisconnect) activeEmit?.({ kind: "disconnect" });
    if (patch.seedLog && activeEmit) {
      const enc = new TextEncoder();
      for (let i = 1; i <= patch.seedLog; i += 1) {
        activeEmit({ kind: "tx", bytes: enc.encode(`AT+LADDR\r\n`) });
        activeEmit({ kind: "rx", bytes: enc.encode(`+LOG=${String(i).padStart(2, "0")}\r\n`) });
      }
    }
  };

  host.on<Scenario>("scenario", (payload) => {
    if (payload && typeof payload === "object") applyScenario(payload);
  });

  // 供原生 macOS 截图驱动在不渲染任何测试按钮的前提下注入 PIN 拒绝场景。
  keymap.bind("mod+shift+p", () => { rejectPin = true; });

  const session = createTerminalSession(() => {
    let emit: ((event: TransportEvent) => void) | undefined;
    const receive = (line: string) => emit?.({ kind: "rx", bytes: new TextEncoder().encode(line) });
    return {
      onEvent(listener) {
        emit = listener;
        activeEmit = listener;
        return () => {
          if (activeEmit === listener) activeEmit = undefined;
          emit = undefined;
        };
      },
      async open() {
        handshakeCompleted = false;
      },
      async close() {},
      dispose() {},
      async write(bytes) {
        const command = new TextDecoder().decode(bytes).slice(0, -2);
        emit?.({ kind: "tx", bytes });
        if (command === "AT") {
          handshakeCompleted = true;
          receive("+OK\r\n");
          return;
        }
        if (command === "AT+RESET") {
          receive("+OK\r\n");
          return;
        }
        const body = command.slice(3);
        const key = [...values.keys()].find((entry) => body.startsWith(entry));
        if (!key) {
          receive("+ERR\r\n");
          return;
        }
        if (body !== key) {
          if (timeoutPin && key === "PIN") {
            timeoutPin = false;
            return;
          }
          if (timeoutParityWrite && key === "UARTMODE") {
            timeoutParityWrite = false;
            return;
          }
          if (rejectPin && key === "PIN") {
            receive("+ERR\r\n");
          } else {
            values.set(key, body.slice(key.length));
            receive("+OK\r\n");
          }
        } else {
          if (key === "LADDR" && !handshakeCompleted) {
            handshakeCompleted = true;
            receive(`+LADDR=${values.get("LADDR")}\r\n`);
            return;
          }
          if (failParityReadback && key === "UARTMODE") {
            failParityReadback = false;
            return;
          }
          if (failAddressRead && key === "LADDR") {
            failAddressRead = false;
            return;
          }
          receive(`+${key}=${values.get(key)}\r\n`);
        }
      },
    };
  });

  return <TerminalWorkspace session={session} />;
}

mount(ConfigUiFixture);
