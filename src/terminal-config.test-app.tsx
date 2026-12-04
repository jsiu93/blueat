/**
 * [INPUT]: 终端会话、NSH 测试窗口和确定性的 BT578 报文。
 * [OUTPUT]: 配置快照、发送顺序、复连目标及结果的测试观测点。
 * [POS]: 配置用例的传输替身。通过实际会话接口驱动所有操作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { TransportEvent } from "blueat-native";
import { createTerminalSession, type ConfigApplyResult, type ConfigSnapshot, type SettingResult } from "./terminal-session";

function ConfigFixture() {
  const wire = signal<string[]>([]);
  const targets = signal<string[]>([]);
  const requested = signal<ConfigSnapshot | null>(null);
  const applied = signal<readonly ConfigApplyResult[] | null>(null);
  const written = signal<SettingResult | null>(null);
  const values = new Map([
    ["BAUD", "8"], ["UARTMODE", "0,0"], ["NAME", "Original_SPP"],
    ["NAMB", "Original_BLE"], ["PIN", "1234"], ["LADDR", "7BB70E0402DA"],
  ]);
  let partial = false;
  let loseResetReply = false;
  let rejectName = false;

  const session = createTerminalSession(() => {
    let emit: ((event: TransportEvent) => void) | undefined;
    const receive = (line: string) => emit?.({ kind: "rx", bytes: new TextEncoder().encode(line) });
    return {
      onEvent(listener) {
        emit = listener;
        return () => { emit = undefined; };
      },
      async open(_kind, id) { targets.update((rows) => [...rows, id]); },
      async close() {},
      dispose() {},
      async write(bytes) {
        const command = new TextDecoder().decode(bytes).slice(0, -2);
        wire.update((rows) => [...rows, command]);
        emit?.({ kind: "tx", bytes });
        if (command === "AT+RESET") {
          if (loseResetReply) emit?.({ kind: "disconnect" });
          else receive("+OK\r\n");
          return;
        }

        const body = command.slice(3);
        const key = [...values.keys()].find((entry) => body.startsWith(entry));
        if (!key) throw new Error(`Unexpected fixture command ${command}`);
        if (body !== key) {
          if (rejectName && key === "NAME") receive("+ERR\r\n");
          else {
            values.set(key, body.slice(key.length));
            receive("+OK\r\n");
          }
        } else if (partial && key === "BAUD") receive("+BA");
        else if (partial && key === "NAME") receive("+NAME=bad name\r\n");
        else if (partial && key === "PIN") receive("+ERR\r\n");
        else receive(`+${key}=${values.get(key)}\r\n`);
      },
    };
  });

  const read = async () => requested.set(await session.readAll());

  return (
    <View>
      <Text>{`selected=${session.selected()}`}</Text>
      <Text>{`link=${session.link()}`}</Text>
      <Text>{`waiting=${session.waiting()}`}</Text>
      <Text>{`notice=${session.notice()}`}</Text>
      <Text>{`wire=${JSON.stringify(wire())}`}</Text>
      <Text>{`targets=${JSON.stringify(targets())}`}</Text>
      <Text>{`snapshot=${JSON.stringify(session.snapshot())}`}</Text>
      <Text>{`requested=${JSON.stringify(requested())}`}</Text>
      <Text>{`applied=${JSON.stringify(applied())}`}</Text>
      <Text>{`written=${JSON.stringify(written())}`}</Text>
      <Button testID="connect" onPress={session.connect}><Text>Connect</Text></Button>
      <Button testID="read" onPress={read}><Text>Read</Text></Button>
      <Button testID="read-partial" onPress={() => { partial = true; return read(); }}><Text>Read with failures</Text></Button>
      <Button testID="apply" onPress={async () => {
        applied.set(await session.applyConfig({ parity: 2, baud: 7, pin: "00a1", bleName: "Original_BLE", name: "BlueAT/Lab" }));
      }}><Text>Apply</Text></Button>
      <Button testID="reject-name" onPress={() => { rejectName = true; }}><Text>Reject name</Text></Button>
      <Button testID="write-name" onPress={async () => written.set(await session.setName("BlueAT/Lab"))}><Text>Write name</Text></Button>
      <Button testID="invalid-name" onPress={async () => written.set(await session.setName(""))}><Text>Empty name</Text></Button>
      <Button testID="reset" onPress={async () => written.set(await session.reset())}><Text>Reset</Text></Button>
      <Button testID="reset-without-reply" onPress={async () => {
        loseResetReply = true;
        written.set(await session.reset());
      }}><Text>Reset with transport drop</Text></Button>
    </View>
  );
}

mount(ConfigFixture);
