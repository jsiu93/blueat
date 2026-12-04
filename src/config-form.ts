/**
 * [INPUT]: 终端会话公开接口与 BT578 参数规格和校验函数。
 * [OUTPUT]: 表单草稿、即时校验、差异计算、逐项应用结果及重启确认编排。
 * [POS]: 参数配置区的状态控制器。集中同步快照与草稿，隔离 UI 渲染与协议规则。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { batch, computed, effect, signal } from "nsh";
import { BT578_COMMANDS, validParameter, type BaudCode, type ParityCode } from "./protocol/bt578.commands";
import type { ConfigApplyResult, ConfigDiff, ConfigField, ConfigReading, ConfigSnapshot, TerminalSession } from "./terminal-session";

export type ConfigDraft = {
  baud: BaudCode | null;
  parity: ParityCode | null;
  name: string;
  bleName: string;
  pin: string;
};

export type ValidationErrorKey = "nameRequired" | "nameTooLong" | "nameChars" | "pinLength" | "pinChars";
export type TextConfigField = "name" | "bleName" | "pin";
export type ApplyResultMap = Partial<Record<ConfigField, ConfigApplyResult["result"]>>;

export type FieldOutcome =
  | { kind: "validation"; error: ValidationErrorKey }
  | { kind: "applied" }
  | { kind: "unchanged" }
  | { kind: "notApplied" }
  | { kind: "reconnectFailed" }
  | { kind: "error"; error: Exclude<ConfigApplyResult["result"]["kind"], "ok" | "unchanged" | "notApplied"> | "invalidReply" };

export const BAUD_CODES = Object.keys(BT578_COMMANDS.BAUD.rates).map((code) => Number(code) as BaudCode);
export const PARITY_CODES = Object.keys(BT578_COMMANDS.UARTMODE.parity).map((code) => Number(code) as ParityCode);

export const EMPTY_DRAFT: ConfigDraft = {
  baud: null,
  parity: null,
  name: "",
  bleName: "",
  pin: "",
};

/** 从当前快照生成表单草稿；读取失败的项留空以防误写。 */
export function draftFromSnapshot(snapshot: ConfigSnapshot | null): ConfigDraft {
  if (!snapshot) return { ...EMPTY_DRAFT };
  return {
    baud: snapshot.baud.kind === "ok" ? snapshot.baud.value : null,
    parity: snapshot.parity.kind === "ok" ? snapshot.parity.value : null,
    name: snapshot.name.kind === "ok" ? snapshot.name.value : "",
    bleName: snapshot.bleName.kind === "ok" ? snapshot.bleName.value : "",
    pin: snapshot.pin.kind === "ok" ? snapshot.pin.value : "",
  };
}

/** 校验名称或配对密码输入，复用协议层的唯一规格。 */
export function validateTextField(field: TextConfigField, value: string): ValidationErrorKey | null {
  if (field === "pin") {
    if (value.length > 0 && !BT578_COMMANDS.PIN.characters.test(value)) return "pinChars";
    return validParameter("PIN", value) ? null : "pinLength";
  }
  if (value.length === 0) return "nameRequired";
  if (value.length > BT578_COMMANDS.NAME.maxLength) return "nameTooLong";
  return validParameter(field === "name" ? "NAME" : "NAMB", value) ? null : "nameChars";
}

/** 计算草稿与当前可读快照之间的差异子集。 */
export function computeConfigDiff(snapshot: ConfigSnapshot | null, draft: ConfigDraft): ConfigDiff {
  if (!snapshot) return {};
  const diff: { -readonly [K in ConfigField]?: ConfigDiff[K] } = {};
  if (snapshot.baud.kind === "ok" && draft.baud !== null && draft.baud !== snapshot.baud.value) {
    diff.baud = draft.baud;
  }
  if (snapshot.parity.kind === "ok" && draft.parity !== null && draft.parity !== snapshot.parity.value) {
    diff.parity = draft.parity;
  }
  if (snapshot.name.kind === "ok" && draft.name !== snapshot.name.value) {
    diff.name = draft.name;
  }
  if (snapshot.bleName.kind === "ok" && draft.bleName !== snapshot.bleName.value) {
    diff.bleName = draft.bleName;
  }
  if (snapshot.pin.kind === "ok" && draft.pin !== snapshot.pin.value) {
    diff.pin = draft.pin;
  }
  return diff;
}

/** 汇总单字段的就地反馈：即时校验优先于应用结果，再回落至快照读取失败。 */
export function resolveFieldOutcome(
  validationError: ValidationErrorKey | null,
  applyResult: ConfigApplyResult["result"] | undefined,
  reading: ConfigReading<unknown> | undefined,
): FieldOutcome | null {
  if (validationError) return { kind: "validation", error: validationError };
  if (applyResult) {
    if (applyResult.kind === "ok") {
      if (applyResult.recovery?.kind === "reconnectFailed") return { kind: "reconnectFailed" };
      return { kind: "applied" };
    }
    if (applyResult.kind === "unchanged") return { kind: "unchanged" };
    if (applyResult.kind === "notApplied") return { kind: "notApplied" };
    return { kind: "error", error: applyResult.kind };
  }
  if (reading && reading.kind !== "ok") {
    return { kind: "error", error: reading.kind };
  }
  return null;
}

export function createConfigForm(session: TerminalSession) {
  const draft = signal<ConfigDraft>({ ...EMPTY_DRAFT });
  const applyResults = signal<ApplyResultMap>({});
  const reading = signal(false);
  const applying = signal(false);
  let previousSnapshot: ConfigSnapshot | null = null;

  effect(() => {
    const current = session.snapshot();
    const link = session.link();
    if (current === null && previousSnapshot !== null) {
      batch(() => {
        draft.set({ ...EMPTY_DRAFT });
        if (link !== "restarting") applyResults.set({});
      });
    } else if (current !== null && (previousSnapshot === null || (current !== previousSnapshot && !applying()))) {
      draft.set(draftFromSnapshot(current));
    }
    previousSnapshot = current;
  });

  const fieldLoaded = (field: ConfigField) => session.snapshot()?.[field].kind === "ok";

  const validationErrors = computed<Record<TextConfigField, ValidationErrorKey | null>>(() => {
    const current = draft();
    return {
      name: fieldLoaded("name") ? validateTextField("name", current.name) : null,
      bleName: fieldLoaded("bleName") ? validateTextField("bleName", current.bleName) : null,
      pin: fieldLoaded("pin") ? validateTextField("pin", current.pin) : null,
    };
  });

  const diff = computed(() => computeConfigDiff(session.snapshot(), draft()));
  const hasChanges = computed(() => Object.keys(diff()).length > 0);
  const hasValidationErrors = computed(() => {
    const errors = validationErrors();
    return errors.name !== null || errors.bleName !== null || errors.pin !== null;
  });

  const restarting = () => session.link() === "restarting";
  const connected = () => session.link() === "connected";
  const busy = () => session.waiting() || reading() || applying() || restarting();
  const canOperate = () => connected() && !busy();
  const canEditField = (field: ConfigField) => canOperate() && fieldLoaded(field);
  const canApply = () => canOperate() && hasChanges() && !hasValidationErrors();

  function updateField<K extends ConfigField>(field: K, value: ConfigDraft[K]) {
    batch(() => {
      draft.update((current) => ({ ...current, [field]: value }));
      if (applyResults()[field] !== undefined) {
        applyResults.update((current) => {
          const next = { ...current };
          delete next[field];
          return next;
        });
      }
    });
  }

  async function readAll() {
    if (!canOperate()) return;
    batch(() => {
      reading.set(true);
      applyResults.set({});
    });
    try {
      const next = await session.readAll();
      if (session.snapshot() === next) draft.set(draftFromSnapshot(next));
    } finally {
      reading.set(false);
    }
  }

  async function apply() {
    const changes = diff();
    if (!canApply() || Object.keys(changes).length === 0) return;
    batch(() => {
      applying.set(true);
      applyResults.set({});
    });
    try {
      const results = await session.applyConfig(changes);
      const nextMap: ApplyResultMap = {};
      for (const entry of results) nextMap[entry.field] = entry.result;
      applyResults.set(nextMap);
    } finally {
      applying.set(false);
    }
  }

  async function reset() {
    if (!canOperate()) return;
    applyResults.set({});
    await session.reset();
  }

  function fieldOutcome(field: ConfigField): FieldOutcome | null {
    const validation = field === "name" || field === "bleName" || field === "pin"
      ? validationErrors()[field]
      : null;
    return resolveFieldOutcome(validation, applyResults()[field], session.snapshot()?.[field]);
  }

  const address = () => {
    const readingAddress = session.snapshot()?.address;
    if (readingAddress?.kind === "ok") return readingAddress.value;
    return session.address();
  };

  return {
    draft: () => draft(),
    diff,
    hasChanges,
    validationErrors,
    hasValidationErrors,
    applyResults: () => applyResults(),
    reading: () => reading(),
    applying: () => applying(),
    restarting,
    canOperate,
    canEditField,
    canApply,
    fieldOutcome,
    address,
    setBaud: (code: BaudCode) => updateField("baud", code),
    setParity: (code: ParityCode) => updateField("parity", code),
    setName: (value: string) => updateField("name", value),
    setBleName: (value: string) => updateField("bleName", value),
    setPin: (value: string) => updateField("pin", value),
    readAll,
    apply,
    reset,
  };
}

export type ConfigForm = ReturnType<typeof createConfigForm>;
