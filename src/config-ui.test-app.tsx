/**
 * [INPUT]: 完整工作区组件 TerminalWorkspace、真实终端会话与可控 BT578 传输替身。
 * [OUTPUT]: 供界面集成测试驱动的真实 BlueAT 桌面工作区。
 * [POS]: 界面集成测试宿主。不改生产代码行为，只替换底层传输设备以覆写应答场景。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { mount, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { TransportEvent } from "blueat-native";
import { TerminalWorkspace } from "./Terminal";
import { createTerminalSession } from "./terminal-session";

function ConfigUiFixture() {
  const values = new Map([
    ["BAUD", "8"],
    ["UARTMODE", "0,0"],
    ["NAME", "Original_SPP"],
    ["NAMB", "Original_BLE"],
    ["PIN", "1234"],
    ["LADDR", "7BB70E0402DA"],
  ]);
  let rejectPin = false;

  const session = createTerminalSession(() => {
    let emit: ((event: TransportEvent) => void) | undefined;
    const receive = (line: string) => emit?.({ kind: "rx", bytes: new TextEncoder().encode(line) });
    return {
      onEvent(listener) {
        emit = listener;
        return () => { emit = undefined; };
      },
      async open() {},
      async close() {},
      dispose() {},
      async write(bytes) {
        const command = new TextDecoder().decode(bytes).slice(0, -2);
        emit?.({ kind: "tx", bytes });
        if (command === "AT") {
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
          if (rejectPin && key === "PIN") {
            receive("+ERR\r\n");
          } else {
            values.set(key, body.slice(key.length));
            receive("+OK\r\n");
          }
        } else {
          receive(`+${key}=${values.get(key)}\r\n`);
        }
      },
    };
  });

  return (
    <View class="flex-1">
      <TerminalWorkspace session={session} />
      <Button testID="fixture-reject-pin" onPress={() => { rejectPin = true; }}>
        <Text>reject-pin</Text>
      </Button>
    </View>
  );
}

mount(ConfigUiFixture);
