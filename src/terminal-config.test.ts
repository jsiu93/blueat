/**
 * [INPUT]: 配置测试入口、NSH 手动时钟与重启扫描样本。
 * [OUTPUT]: 部分查询失败、差异应用和复连上限的回归验证。
 * [POS]: 从会话公开接口验证事务边界及同设备重连。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, open, test } from "nsh/test";
import { RESPONSE_TIMEOUT_MS } from "./protocol/bt578";
import { RECONNECT_BACKOFF_MS, type ConfigApplyResult, type ConfigSnapshot, type SettingResult } from "./terminal-session";

const device = { id: "ble:original", name: "BT578_BLE_TEST", kind: "ble", bt578: true } as const;
const decoy = { ...device, id: "ble:decoy" };
const renamed = { ...device, name: "Renamed", bt578: false };
const queries = ["AT+BAUD", "AT+UARTMODE", "AT+NAME", "AT+NAMB", "AT+PIN", "AT+LADDR"];

async function fixture(afterScan: (attempt: number) => (typeof device | typeof decoy | typeof renamed)[] = () => [device]) {
  let scans = 0;
  const app = await open("./terminal-config.test-app.tsx", {
    platform: "macos", width: 780, height: 780, clock: {},
    modules: { "blueat-native": {
      "Transport.listDevices": async () => ({ devices: scans++ === 0 ? [device] : afterScan(scans - 1), serialUnavailable: false }),
    } },
  });
  await app.waitFor(`text:selected=${device.id}`);
  await app.press("id:connect");
  await app.waitFor("text:link=connected");
  return { app, scans: () => scans };
}

function value<T>(app: Awaited<ReturnType<typeof open>>, key: string): T {
  const prefix = `${key}=`;
  const text = app.texts().find((entry) => entry.startsWith(prefix));
  if (text === undefined) throw new Error(`Missing fixture value ${key}`);
  return JSON.parse(text.slice(prefix.length)) as T;
}

test("readAll keeps every field and continues after a partial line times out", async () => {
  const { app } = await fixture();
  await app.press("id:read-partial");
  expect(app.texts()).toContain("waiting=true");
  expect(value(app, "wire")).toEqual(["AT+LADDR", "AT+BAUD"]);

  await app.press("id:write-name");
  expect(value(app, "written")).toEqual({ kind: "busy" });
  await app.wait(RESPONSE_TIMEOUT_MS);
  expect(value(app, "wire")).toEqual(["AT+LADDR", ...queries]);
  const snapshot = value<ConfigSnapshot>(app, "requested");
  expect(snapshot).toEqual({
    baud: { kind: "timeout" },
    parity: { kind: "ok", value: 0, line: "+UARTMODE=0,0" },
    name: { kind: "invalidReply", line: "+NAME=bad name" },
    bleName: { kind: "ok", value: "Original_BLE", line: "+NAMB=Original_BLE" },
    pin: { kind: "deviceError" },
    address: { kind: "ok", value: "7BB70E0402DA", line: "+LADDR=7BB70E0402DA" },
  });
  expect(value(app, "snapshot")).toEqual(snapshot);
});

test("applyConfig skips equal values, sends UARTMODE last and reads again after reconnecting by ID", async () => {
  const { app, scans } = await fixture((attempt) => attempt === 1 ? [decoy] : [decoy, renamed]);
  await app.press("id:read");
  await app.press("id:apply");
  const setters = ["AT+NAMEBlueAT/Lab", "AT+PIN00a1", "AT+BAUD7", "AT+UARTMODE0,2"];
  expect(value(app, "wire")).toEqual(["AT+LADDR", ...queries, ...setters]);
  expect(app.texts()).toContain("link=restarting");
  expect(value(app, "snapshot")).toBe(null);

  await app.wait(RECONNECT_BACKOFF_MS[0]);
  expect(value(app, "targets")).toEqual([device.id]);
  await app.wait(RECONNECT_BACKOFF_MS[1]);
  await app.waitFor("text:link=connected");
  expect(scans()).toBe(3);
  expect(value(app, "targets")).toEqual([device.id, device.id]);
  expect(value(app, "wire")).toEqual(["AT+LADDR", ...queries, ...setters, "AT+LADDR", ...queries]);
  const results = value<ConfigApplyResult[]>(app, "applied");
  expect(results.map(({ field, result }) => [field, result.kind])).toEqual([
    ["name", "ok"], ["bleName", "unchanged"], ["pin", "ok"], ["baud", "ok"], ["parity", "ok"],
  ]);
  expect(results[4].result).toMatchObject({ line: "+OK", recovery: { kind: "reconnected" } });
  expect(value(app, "snapshot")).toMatchObject({ baud: { value: 7 }, parity: { value: 2 }, pin: { value: "00a1" } });
});

test("applyConfig needs a verified difference and stops after a failed write", async () => {
  const { app } = await fixture();
  await app.press("id:invalid-name");
  expect(value(app, "written")).toEqual({ kind: "invalidParameter" });
  await app.press("id:apply");
  expect(value(app, "wire")).toEqual(["AT+LADDR"]);
  expect(value<ConfigApplyResult[]>(app, "applied")[0]).toMatchObject({ result: { kind: "valueUnavailable" } });

  await app.press("id:read");
  await app.press("id:reject-name");
  await app.press("id:apply");
  expect(value(app, "wire")).toEqual(["AT+LADDR", ...queries, "AT+NAMEBlueAT/Lab"]);
  expect(value<ConfigApplyResult[]>(app, "applied").map(({ result }) => result.kind)).toEqual([
    "deviceError", "unchanged", "notApplied", "notApplied", "notApplied",
  ]);
  expect(app.texts()).toContain("link=connected");
});

test("reset recovers when BLE disconnects before the acknowledgement", async () => {
  const { app } = await fixture();
  await app.press("id:reset-without-reply");
  expect(app.texts()).toContain("link=restarting");
  await app.wait(RECONNECT_BACKOFF_MS[0]);
  await app.waitFor("text:link=connected");
  const result = value<SettingResult>(app, "written");
  expect(result).toMatchObject({ kind: "disconnected", recovery: { kind: "reconnected" } });
  expect(value(app, "wire")).toEqual(["AT+LADDR", "AT+RESET", "AT+LADDR", ...queries]);
});

test("restart stops after the bounded scans and exposes the reconnect failure", async () => {
  const { app, scans } = await fixture(() => [decoy]);
  await app.press("id:reset");
  expect(app.texts()).toContain("link=restarting");
  for (const [index, delay] of RECONNECT_BACKOFF_MS.entries()) {
    await app.wait(delay / 2);
    expect(scans()).toBe(index + 1);
    await app.wait(delay * 0.75);
    expect(scans()).toBe(index + 2);
  }
  await app.wait(10000);
  expect(scans()).toBe(4);
  expect(value(app, "targets")).toEqual([device.id]);
  expect(app.texts()).toContain("link=idle");
  expect(app.texts()).toContain("notice=reconnectFailed");
  expect(value(app, "written")).toEqual({ kind: "ok", line: "+OK", recovery: { kind: "reconnectFailed" } });
});
