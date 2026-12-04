/**
 * [INPUT]: NSH 测试窗口、可控传输替身及终端会话。
 * [OUTPUT]: 供测试观察的握手状态、写入、关闭和释放事件。
 * [POS]: 终端会话的测试入口。按步骤投递传输驱动的事件。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { TransportEvent } from "blueat-native";
import { createTerminalSession } from "./terminal-session";

function SessionFixture() {
  const writes = signal(0);
  const closing = signal(0);
  const disposed = signal(0);
  const wire = signal("");
  let receive: ((event: TransportEvent) => void) | undefined;
  let transmitted: Uint8Array | undefined;
  let finishClose: (() => void) | undefined;
  const transport = {
    onEvent(listener: (event: TransportEvent) => void) {
      receive = listener;
      return () => { receive = undefined; };
    },
    async open() {},
    async write(bytes: Uint8Array) {
      transmitted = bytes;
      writes.update((count) => count + 1);
      wire.set([...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join(" "));
    },
    close() {
      closing.update((count) => count + 1);
      return new Promise<void>((resolve) => { finishClose = resolve; });
    },
    dispose() { disposed.update((count) => count + 1); },
  };
  const session = createTerminalSession(() => transport);
  const reply = (text: string) => receive?.({ kind: "rx", bytes: new TextEncoder().encode(text) });

  return (
    <View>
      <Text>{`selected=${session.selected()}`}</Text>
      <Text>{`link=${session.link()}`}</Text>
      <Text>{`notice=${session.notice()}`}</Text>
      <Text>{`reply=${session.reply()}`}</Text>
      <Text>{`address=${session.address()}`}</Text>
      <Text>{`writes=${writes()} frame=${wire()}`}</Text>
      <Text>{`close=${closing()} dispose=${disposed()}`}</Text>
      <Button testID="connect" onPress={session.connect}><Text>Connect</Text></Button>
      <Button testID="disconnect" onPress={session.disconnect}><Text>Disconnect</Text></Button>
      <Button testID="send-query" onPress={() => session.send("AT+BAUD")}><Text>Query</Text></Button>
      <Button testID="test" onPress={session.test}><Text>Test AT</Text></Button>
      <Button testID="address" onPress={() => reply("+LADDR=7BB70E0402DA\r\n")}><Text>Address</Text></Button>
      <Button testID="tx" onPress={() => receive?.({ kind: "tx", bytes: transmitted })}><Text>TX</Text></Button>
      <Button testID="ack" onPress={() => reply("+OK\r\n")}><Text>ACK</Text></Button>
      <Button testID="partial-ack" onPress={() => reply("+O")}><Text>ACK start</Text></Button>
      <Button testID="finish-ack" onPress={() => reply("K\r\n")}><Text>ACK end</Text></Button>
      <Button testID="eof" onPress={() => receive?.({ kind: "disconnect" })}><Text>EOF</Text></Button>
      <Button testID="finish-close" onPress={() => finishClose?.()}><Text>Finish close</Text></Button>
    </View>
  );
}

mount(SessionFixture);
