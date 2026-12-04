/**
 * [INPUT]: 终端会话测试入口、设备扫描替身及 NSH 手动时钟。
 * [OUTPUT]: 双传输握手、串口回退与设备释放的回归验证。
 * [POS]: 终端生命周期测试。保留生产握手计时与状态转换。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, open, test } from "nsh/test";
import { RESPONSE_TIMEOUT_MS } from "./protocol/bt578";

const LADDR_FRAME = "41 54 2b 4c 41 44 44 52 0d 0a";

async function openSession(kind: "ble" | "serial" = "serial") {
  const app = await open("./terminal-session.test-app.tsx", {
    platform: "macos",
    clock: {},
    modules: {
      "blueat-native": {
        "Transport.listDevices": async () => ({
          devices: [{ id: `${kind}:fixture`, name: "fixture", kind, bt578: true }],
          serialUnavailable: false,
        }),
      },
    },
  });
  await app.waitFor(`text:selected=${kind}:fixture`);
  expect(app.texts()).toContain("link=idle");
  return app;
}

test("opening a port requires a transmitted AT and complete ACK before connected", async () => {
  const app = await openSession();
  await app.press("id:connect");
  expect(app.texts()).toContain("link=handshaking");
  expect(app.texts()).toContain("writes=1 frame=41 54 0d 0a");

  await app.press("id:send-query");
  await app.press("id:ack");
  expect(app.texts()).toContain("link=handshaking");
  expect(app.texts()).toContain("writes=1 frame=41 54 0d 0a");
  await app.press("id:tx");
  await app.press("id:partial-ack");
  expect(app.texts()).toContain("link=handshaking");
  await app.press("id:finish-ack");
  expect(app.texts()).toContain("link=connected");
  expect(app.texts()).toContain("reply=+OK");

  await app.press("id:eof");
  expect(app.texts()).toContain("link=idle");
  expect(app.texts()).toContain("notice=linkLost");
  expect(app.texts()).toContain("close=0 dispose=1");
});

test("serial falls back to AT+LADDR only after AT times out", async () => {
  const app = await openSession();
  await app.press("id:connect");
  await app.press("id:tx");
  await app.press("id:partial-ack");
  await app.wait(RESPONSE_TIMEOUT_MS);
  expect(app.texts()).toContain("link=handshaking");
  expect(app.texts()).toContain(`writes=2 frame=${LADDR_FRAME}`);
  await app.press("id:tx");
  await app.press("id:address");
  expect(app.texts()).toContain("link=connected");
  expect(app.texts()).toContain("address=7BB70E0402DA");
});

test("BLE connects with AT+LADDR, uses it for Test AT, and clears the address on disconnect", async () => {
  const app = await openSession("ble");
  await app.press("id:connect");
  expect(app.texts()).toContain(`writes=1 frame=${LADDR_FRAME}`);
  await app.press("id:tx");
  await app.press("id:ack");
  expect(app.texts()).toContain("link=handshaking");

  await app.press("id:address");
  expect(app.texts()).toContain("link=connected");
  expect(app.texts()).toContain("address=7BB70E0402DA");
  await app.press("id:test");
  expect(app.texts()).toContain(`writes=2 frame=${LADDR_FRAME}`);
  await app.press("id:tx");
  await app.press("id:address");
  expect(app.texts()).toContain("reply=+LADDR=7BB70E0402DA");

  await app.press("id:eof");
  expect(app.texts()).toContain("link=idle");
  expect(app.texts()).toContain("address=null");
  expect(app.texts()).toContain("notice=linkLost");
});

test("two unanswered attempts close the port before restoring the idle state", async () => {
  const app = await openSession();
  await app.press("id:connect");
  await app.wait(RESPONSE_TIMEOUT_MS * 2);
  expect(app.texts()).toContain("link=closing");
  expect(app.texts()).toContain(`writes=2 frame=${LADDR_FRAME}`);
  expect(app.texts()).toContain("close=1 dispose=0");
  await app.press("id:finish-close");
  expect(app.texts()).toContain("link=idle");
  expect(app.texts()).toContain("notice=handshakeTimeout");
  expect(app.texts()).toContain("close=1 dispose=1");
});

test("disconnect during the handshake cancels the timer and ignores late ACKs", async () => {
  const app = await openSession();
  await app.press("id:connect");
  await app.press("id:tx");
  await app.press("id:disconnect");
  await app.press("id:ack");
  expect(app.texts()).toContain("link=closing");
  await app.press("id:finish-close");
  await app.wait(RESPONSE_TIMEOUT_MS * 2);
  expect(app.texts()).toContain("link=idle");
  expect(app.texts()).toContain("notice=null");
  expect(app.texts()).toContain("writes=1 frame=41 54 0d 0a");
});
