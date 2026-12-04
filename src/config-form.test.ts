/**
 * [INPUT]: 参数表单纯函数（实体串口判定、差异计算、阻塞待提交、输入校验、快照合并、地址与字段反馈解析）。
 * [OUTPUT]: 参数配置表单核心规则的单元测试。
 * [POS]: 验证 P1/P2 全部纯状态规则与协议校验的一致性。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, test } from "nsh/test";
import {
  computeConfigDiff,
  draftFromSnapshot,
  hasBlockedPendingEdits,
  isPhysicalSerial,
  resolveAddressState,
  resolveFieldOutcome,
  validateTextField,
} from "./config-form";
import type { ConfigSnapshot } from "./terminal-session";

const okSnapshot: ConfigSnapshot = {
  baud: { kind: "ok", value: 8, line: "+BAUD=8" },
  parity: { kind: "ok", value: 0, line: "+UARTMODE=0,0" },
  name: { kind: "ok", value: "BT578_SPP_DEMO", line: "+NAME=BT578_SPP_DEMO" },
  bleName: { kind: "ok", value: "BT578_BLE_DEMO", line: "+NAMB=BT578_BLE_DEMO" },
  pin: { kind: "ok", value: "0000", line: "+PIN=0000" },
  address: { kind: "ok", value: "7BB70E0402DA", line: "+LADDR=7BB70E0402DA" },
};

test("isPhysicalSerial gates USB and PCI serial ports while allowing BLE and Bluetooth SPP", () => {
  expect(isPhysicalSerial(undefined)).toBe(false);
  expect(isPhysicalSerial({ kind: "ble" })).toBe(false);
  expect(isPhysicalSerial({ kind: "serial", portKind: "bluetooth" })).toBe(false);
  expect(isPhysicalSerial({ kind: "serial", portKind: "unknown" })).toBe(false);
  expect(isPhysicalSerial({ kind: "serial", portKind: "usb" })).toBe(true);
  expect(isPhysicalSerial({ kind: "serial", portKind: "pci" })).toBe(true);
});

test("draftFromSnapshot preserves pending edits while updating unedited fields", () => {
  const updated: ConfigSnapshot = {
    ...okSnapshot,
    baud: { kind: "ok", value: 6, line: "+BAUD=6" },
    bleName: { kind: "ok", value: "BLE_NEW", line: "+NAMB=BLE_NEW" },
  };
  expect(draftFromSnapshot(updated, { name: "Kept_SPP", pin: "00a1" })).toEqual({
    baud: 6,
    parity: 0,
    name: "Kept_SPP",
    bleName: "BLE_NEW",
    pin: "00a1",
  });
});

test("computeConfigDiff returns changed readable fields and excludes locked UART fields", () => {
  const initial = draftFromSnapshot(okSnapshot);
  expect(computeConfigDiff(null, initial)).toEqual({});
  expect(computeConfigDiff(okSnapshot, initial)).toEqual({});

  const edited = { ...initial, baud: 7 as const, parity: 2 as const, name: "BlueAT/Lab-1", pin: "00a1" };
  expect(computeConfigDiff(okSnapshot, edited)).toEqual({
    baud: 7,
    parity: 2,
    name: "BlueAT/Lab-1",
    pin: "00a1",
  });
  expect(computeConfigDiff(okSnapshot, edited, { lockUart: true })).toEqual({
    name: "BlueAT/Lab-1",
    pin: "00a1",
  });
});

test("hasBlockedPendingEdits blocks apply when any pending field lacks a readable baseline", () => {
  const timedOutPin: ConfigSnapshot = { ...okSnapshot, pin: { kind: "timeout" } };
  expect(hasBlockedPendingEdits(timedOutPin, { pin: "00a1", parity: 2 })).toBe(true);
  expect(hasBlockedPendingEdits(timedOutPin, { parity: 2 })).toBe(false);
  expect(hasBlockedPendingEdits(okSnapshot, { pin: "00a1", parity: 2 })).toBe(false);
});

test("validateTextField enforces BT578 name and PIN rules", () => {
  expect(validateTextField("name", "BT578_SPP-1/Lab")).toBe(null);
  expect(validateTextField("bleName", "123456789012345678")).toBe(null);
  expect(validateTextField("name", "")).toBe("nameRequired");
  expect(validateTextField("bleName", "1234567890123456789")).toBe("nameTooLong");
  expect(validateTextField("name", "BT578 SPP")).toBe("nameChars");
  expect(validateTextField("name", "BT578@Lab")).toBe("nameChars");

  expect(validateTextField("pin", "00aZ")).toBe(null);
  expect(validateTextField("pin", "123")).toBe("pinLength");
  expect(validateTextField("pin", "12345")).toBe("pinLength");
  expect(validateTextField("pin", "12-4")).toBe("pinChars");
});

test("resolveFieldOutcome separates write ack, reconnect failure, and post-restart readback failure", () => {
  expect(resolveFieldOutcome("nameChars", { kind: "ok", line: "+OK" }, { kind: "timeout" })).toEqual({
    kind: "validation",
    error: "nameChars",
  });
  expect(resolveFieldOutcome(null, { kind: "ok", line: "+OK" }, okSnapshot.name)).toEqual({ kind: "applied" });
  expect(resolveFieldOutcome(
    null,
    { kind: "ok", line: "+OK", recovery: { kind: "reconnected", snapshot: { ...okSnapshot, parity: { kind: "timeout" } } } },
    { kind: "timeout" },
  )).toEqual({ kind: "appliedReadbackFailed", readError: "timeout" });
  expect(resolveFieldOutcome(
    null,
    { kind: "ok", line: "+OK", recovery: { kind: "reconnectFailed" } },
    undefined,
  )).toEqual({ kind: "reconnectFailed" });
  expect(resolveFieldOutcome(
    null,
    { kind: "timeout", recovery: { kind: "reconnectFailed" } },
    undefined,
  )).toEqual({ kind: "errorReconnectFailed", error: "timeout" });
  expect(resolveFieldOutcome(null, { kind: "notApplied" }, okSnapshot.baud)).toEqual({ kind: "notApplied" });
  expect(resolveFieldOutcome(null, { kind: "deviceError" }, okSnapshot.pin)).toEqual({
    kind: "error",
    error: "deviceError",
  });
  expect(resolveFieldOutcome(null, undefined, { kind: "invalidReply", line: "+NAME=bad" })).toEqual({
    kind: "error",
    error: "invalidReply",
  });
  expect(resolveFieldOutcome(null, undefined, okSnapshot.baud)).toBe(null);
});

test("resolveAddressState distinguishes confirmed read, handshake cache, and read failure", () => {
  expect(resolveAddressState(null, null)).toEqual({ kind: "empty" });
  expect(resolveAddressState(null, "7BB70E0402DA")).toEqual({ kind: "handshake", value: "7BB70E0402DA" });
  expect(resolveAddressState(okSnapshot, "7BB70E0402DA")).toEqual({ kind: "ok", value: "7BB70E0402DA" });
  expect(resolveAddressState({ ...okSnapshot, address: { kind: "timeout" } }, "7BB70E0402DA")).toEqual({
    kind: "readFailed",
    error: "timeout",
    cached: "7BB70E0402DA",
  });
});
