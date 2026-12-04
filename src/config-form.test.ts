/**
 * [INPUT]: 参数表单纯函数（差异计算、输入校验、快照映射、字段反馈解析）。
 * [OUTPUT]: 参数配置表单逻辑的单元测试。
 * [POS]: 验证表单状态判定与协议校验的一致性。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, test } from "nsh/test";
import { computeConfigDiff, draftFromSnapshot, resolveFieldOutcome, validateTextField } from "./config-form";
import type { ConfigSnapshot } from "./terminal-session";

const okSnapshot: ConfigSnapshot = {
  baud: { kind: "ok", value: 8, line: "+BAUD=8" },
  parity: { kind: "ok", value: 0, line: "+UARTMODE=0,0" },
  name: { kind: "ok", value: "BT578_SPP_1A51", line: "+NAME=BT578_SPP_1A51" },
  bleName: { kind: "ok", value: "BT578_BLE_1A51", line: "+NAMB=BT578_BLE_1A51" },
  pin: { kind: "ok", value: "1234", line: "+PIN=1234" },
  address: { kind: "ok", value: "7BB70E0402DA", line: "+LADDR=7BB70E0402DA" },
};

test("computeConfigDiff returns only changed readable fields", () => {
  const initial = draftFromSnapshot(okSnapshot);
  expect(computeConfigDiff(null, initial)).toEqual({});
  expect(computeConfigDiff(okSnapshot, initial)).toEqual({});

  const edited = { ...initial, baud: 7 as const, name: "BlueAT/Lab-1", pin: "00a1" };
  expect(computeConfigDiff(okSnapshot, edited)).toEqual({
    baud: 7,
    name: "BlueAT/Lab-1",
    pin: "00a1",
  });

  const partialSnapshot: ConfigSnapshot = {
    ...okSnapshot,
    baud: { kind: "timeout" },
    pin: { kind: "deviceError" },
  };
  expect(computeConfigDiff(partialSnapshot, edited)).toEqual({
    name: "BlueAT/Lab-1",
  });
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

test("resolveFieldOutcome prioritizes validation over apply and snapshot states", () => {
  expect(resolveFieldOutcome("nameChars", { kind: "ok", line: "+OK" }, { kind: "timeout" })).toEqual({
    kind: "validation",
    error: "nameChars",
  });
  expect(resolveFieldOutcome(null, { kind: "ok", line: "+OK" }, okSnapshot.name)).toEqual({ kind: "applied" });
  expect(resolveFieldOutcome(
    null,
    { kind: "ok", line: "+OK", recovery: { kind: "reconnectFailed" } },
    okSnapshot.parity,
  )).toEqual({ kind: "reconnectFailed" });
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
