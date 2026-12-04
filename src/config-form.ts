/**
 * [INPUT]: 终端会话公开接口、设备信息与 BT578 参数规格和校验函数。
 * [OUTPUT]: 按设备隔离的草稿、快照合并、实体串口门控、即时校验、差异提交与逐项结果。
 * [POS]: 参数配置区状态控制器。管理草稿、快照同步与结果归属，重启确认弹窗由参数面板承担。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { batch, computed, effect, signal } from "nsh";
import type { DeviceInfo } from "blueat-native";
import { BT578_COMMANDS, validParameter, type BaudCode, type ParityCode } from "./protocol/bt578.commands";
import type { ConfigApplyResult, ConfigDiff, ConfigField, ConfigReading, ConfigSnapshot, TerminalSession } from "./terminal-session";

export type ConfigDraft = {
  baud: BaudCode | null;
  parity: ParityCode | null;
  name: string;
  bleName: string;
  pin: string;
};

export type ConfigEdits = Partial<ConfigDraft>;
export type ValidationErrorKey = "nameRequired" | "nameTooLong" | "nameChars" | "pinLength" | "pinChars";
export type TextConfigField = "name" | "bleName" | "pin";
export type FieldErrorKind =
  | Exclude<ConfigApplyResult["result"]["kind"], "ok" | "unchanged" | "notApplied">
  | "invalidReply";

export type FieldOutcome =
  | { kind: "validation"; error: ValidationErrorKey }
  | { kind: "applied" }
  | { kind: "appliedReadbackFailed"; readError: FieldErrorKind }
  | { kind: "unchanged" }
  | { kind: "notApplied" }
  | { kind: "reconnectFailed" }
  | { kind: "errorReconnectFailed"; error: FieldErrorKind }
  | { kind: "error"; error: FieldErrorKind };

export type AddressState =
  | { kind: "ok"; value: string }
  | { kind: "handshake"; value: string }
  | { kind: "readFailed"; error: FieldErrorKind; cached: string | null }
  | { kind: "empty" };

type ApplyResultMap = Partial<Record<ConfigField, ConfigApplyResult["result"]>>;
type ScopedResults = { deviceId: string | null; results: ApplyResultMap };

const FORM_FIELDS = ["baud", "parity", "name", "bleName", "pin"] as const satisfies readonly ConfigField[];
export const BAUD_CODES = Object.keys(BT578_COMMANDS.BAUD.rates).map((code) => Number(code) as BaudCode);
export const PARITY_CODES = Object.keys(BT578_COMMANDS.UARTMODE.parity).map((code) => Number(code) as ParityCode);

export const EMPTY_DRAFT: ConfigDraft = {
  baud: null,
  parity: null,
  name: "",
  bleName: "",
  pin: "",
};

/** 识别已标记为 USB 或 PCI 的实体串口，本阶段禁改波特率与校验位。 */
export function isPhysicalSerial(device: Pick<DeviceInfo, "kind" | "portKind"> | undefined): boolean {
  return !!device && device.kind === "serial" && (device.portKind === "usb" || device.portKind === "pci");
}

/** 将最新快照与同一设备未提交草稿合并；仅未编辑项随新快照更新。 */
export function draftFromSnapshot(snapshot: ConfigSnapshot | null, edits: ConfigEdits = {}): ConfigDraft {
  if (!snapshot) return { ...EMPTY_DRAFT };
  return {
    baud: edits.baud !== undefined ? edits.baud : (snapshot.baud.kind === "ok" ? snapshot.baud.value : null),
    parity: edits.parity !== undefined ? edits.parity : (snapshot.parity.kind === "ok" ? snapshot.parity.value : null),
    name: edits.name !== undefined ? edits.name : (snapshot.name.kind === "ok" ? snapshot.name.value : ""),
    bleName: edits.bleName !== undefined ? edits.bleName : (snapshot.bleName.kind === "ok" ? snapshot.bleName.value : ""),
    pin: edits.pin !== undefined ? edits.pin : (snapshot.pin.kind === "ok" ? snapshot.pin.value : ""),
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

/** 计算草稿与当前可读快照之间的差异子集；实体串口自动排除波特率与校验位。 */
export function computeConfigDiff(
  snapshot: ConfigSnapshot | null,
  draft: ConfigDraft,
  options?: { lockUart?: boolean },
): ConfigDiff {
  if (!snapshot) return {};
  const lockUart = !!options?.lockUart;
  const diff: { -readonly [K in ConfigField]?: ConfigDiff[K] } = {};
  if (!lockUart && snapshot.baud.kind === "ok" && draft.baud !== null && draft.baud !== snapshot.baud.value) {
    diff.baud = draft.baud;
  }
  if (!lockUart && snapshot.parity.kind === "ok" && draft.parity !== null && draft.parity !== snapshot.parity.value) {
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

/** 判断是否存在已编辑但当前基线不可用的待提交项，防止二次点击跳过失败项。 */
export function hasBlockedPendingEdits(
  snapshot: ConfigSnapshot | null,
  edits: ConfigEdits,
  options?: { lockUart?: boolean },
): boolean {
  if (!snapshot) return false;
  const lockUart = !!options?.lockUart;
  for (const field of FORM_FIELDS) {
    if (edits[field] === undefined) continue;
    if (lockUart && (field === "baud" || field === "parity")) continue;
    if (snapshot[field].kind !== "ok") return true;
  }
  return false;
}

/** 汇总单字段的就地反馈，同时保留写入确认、复连结果与最新回读状态。 */
export function resolveFieldOutcome(
  validationError: ValidationErrorKey | null,
  applyResult: ConfigApplyResult["result"] | undefined,
  reading: ConfigReading<unknown> | undefined,
): FieldOutcome | null {
  if (validationError) return { kind: "validation", error: validationError };
  if (applyResult) {
    if ("recovery" in applyResult && applyResult.recovery?.kind === "reconnectFailed") {
      return applyResult.kind === "ok"
        ? { kind: "reconnectFailed" }
        : { kind: "errorReconnectFailed", error: applyResult.kind as FieldErrorKind };
    }
    if (applyResult.kind === "ok") {
      if (reading && reading.kind !== "ok") {
        return { kind: "appliedReadbackFailed", readError: reading.kind };
      }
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

/** 解析只读地址行的状态，区分读取确认、握手缓存和本次读取失败。 */
export function resolveAddressState(
  snapshot: ConfigSnapshot | null,
  handshakeAddress: string | null,
): AddressState {
  if (!snapshot) {
    return handshakeAddress ? { kind: "handshake", value: handshakeAddress } : { kind: "empty" };
  }
  if (snapshot.address.kind === "ok") {
    return { kind: "ok", value: snapshot.address.value };
  }
  return { kind: "readFailed", error: snapshot.address.kind, cached: handshakeAddress };
}

function pruneMatchedEdits(edits: ConfigEdits, snapshot: ConfigSnapshot): ConfigEdits {
  let changed = false;
  const next: ConfigEdits = { ...edits };
  for (const field of FORM_FIELDS) {
    const reading = snapshot[field];
    if (next[field] !== undefined && reading.kind === "ok" && reading.value === next[field]) {
      delete next[field];
      changed = true;
    }
  }
  return changed ? next : edits;
}

const GLOBAL_LINK_NOTICES = new Set(["scanFailed", "openFailed", "handshakeTimeout", "linkLost", "reconnectFailed"]);

export function createConfigForm(session: TerminalSession) {
  const editsByDevice = signal<Record<string, ConfigEdits>>({});
  const scopedResults = signal<ScopedResults>({ deviceId: null, results: {} });
  const reading = signal(false);
  const applying = signal(false);
  const ownsFieldNotice = signal(false);
  const failedScrollTarget = signal<ConfigField | null>(null);
  let applyToken = 0;
  let lastDeviceId: string | null = null;

  const currentDeviceId = () => session.selectedDevice()?.id ?? session.selected();
  const uartLocked = () => isPhysicalSerial(session.selectedDevice());

  const currentEdits = computed<ConfigEdits>(() => {
    const id = currentDeviceId();
    return id ? (editsByDevice()[id] ?? {}) : {};
  });

  const currentResults = computed<ApplyResultMap>(() => {
    const scoped = scopedResults();
    const id = currentDeviceId();
    if (!scoped.deviceId) return {};
    return id === null || scoped.deviceId === id ? scoped.results : {};
  });

  // 切换到其他设备时清理上一台设备的残留结果；快照更新时自动移除已与设备一致的待提交项。
  effect(() => {
    const id = currentDeviceId();
    const snap = session.snapshot();
    if (id !== null && id !== lastDeviceId) {
      lastDeviceId = id;
      batch(() => {
        if (scopedResults().deviceId !== null && scopedResults().deviceId !== id) {
          scopedResults.set({ deviceId: id, results: {} });
        }
        ownsFieldNotice.set(false);
        failedScrollTarget.set(null);
      });
    }
    if (id && snap) {
      const existing = editsByDevice()[id];
      if (existing) {
        const pruned = pruneMatchedEdits(existing, snap);
        if (pruned !== existing) {
          editsByDevice.update((all) => ({ ...all, [id]: pruned }));
        }
      }
    }
  });

  const draft = computed(() => draftFromSnapshot(session.snapshot(), currentEdits()));
  const fieldLoaded = (field: ConfigField) => session.snapshot()?.[field].kind === "ok";

  const validationErrors = computed<Record<TextConfigField, ValidationErrorKey | null>>(() => {
    const current = draft();
    const edits = currentEdits();
    return {
      name: (fieldLoaded("name") || edits.name !== undefined) ? validateTextField("name", current.name) : null,
      bleName: (fieldLoaded("bleName") || edits.bleName !== undefined) ? validateTextField("bleName", current.bleName) : null,
      pin: (fieldLoaded("pin") || edits.pin !== undefined) ? validateTextField("pin", current.pin) : null,
    };
  });

  const diff = computed(() => computeConfigDiff(session.snapshot(), draft(), { lockUart: uartLocked() }));
  const hasChanges = computed(() => Object.keys(diff()).length > 0);
  const blockedPending = computed(() => hasBlockedPendingEdits(session.snapshot(), currentEdits(), { lockUart: uartLocked() }));
  const hasValidationErrors = computed(() => {
    const errors = validationErrors();
    return errors.name !== null || errors.bleName !== null || errors.pin !== null;
  });

  const restarting = () => session.link() === "restarting";
  const connected = () => session.link() === "connected";
  const busy = () => session.waiting() || reading() || applying() || restarting();
  const canOperate = () => connected() && !busy();

  const canEditField = (field: ConfigField) => {
    if (!canOperate() || !fieldLoaded(field)) return false;
    if (uartLocked() && (field === "baud" || field === "parity")) return false;
    return true;
  };

  const canApply = () => canOperate() && hasChanges() && !hasValidationErrors() && !blockedPending();

  function updateField<K extends ConfigField>(field: K, value: ConfigDraft[K]) {
    if (!canEditField(field)) return;
    const id = currentDeviceId();
    if (!id) return;
    const snap = session.snapshot();
    const matchesSnapshot = snap?.[field].kind === "ok" && snap[field].value === value;
    batch(() => {
      editsByDevice.update((all) => {
        const nextDevice = { ...(all[id] ?? {}) };
        if (matchesSnapshot) delete nextDevice[field];
        else nextDevice[field] = value;
        return { ...all, [id]: nextDevice };
      });
      if (currentResults()[field] !== undefined) {
        const nextResults = { ...currentResults() };
        delete nextResults[field];
        scopedResults.set({ deviceId: id, results: nextResults });
      }
      ownsFieldNotice.set(false);
    });
  }

  async function readAll() {
    if (!canOperate()) return;
    const id = currentDeviceId();
    batch(() => {
      reading.set(true);
      ownsFieldNotice.set(false);
      failedScrollTarget.set(null);
      if (id) scopedResults.set({ deviceId: id, results: {} });
    });
    try {
      await session.readAll();
    } finally {
      reading.set(false);
    }
  }

  async function apply() {
    const changes = diff();
    const id = currentDeviceId();
    if (!canApply() || !id || Object.keys(changes).length === 0) return;
    const token = ++applyToken;
    batch(() => {
      applying.set(true);
      ownsFieldNotice.set(true);
      failedScrollTarget.set(null);
      scopedResults.set({ deviceId: id, results: {} });
    });
    try {
      const results = await session.applyConfig(changes);
      const activeId = currentDeviceId();
      if (token !== applyToken || (activeId !== null && activeId !== id)) return;
      const nextMap: ApplyResultMap = {};
      const succeeded = new Set<ConfigField>();
      for (const entry of results) {
        nextMap[entry.field] = entry.result;
        if (entry.result.kind === "ok" || entry.result.kind === "unchanged") {
          succeeded.add(entry.field);
        }
      }
      const firstFailed = FORM_FIELDS.find((field) => {
        const outcome = resolveFieldOutcome(null, nextMap[field], session.snapshot()?.[field]);
        return outcome !== null && (
          outcome.kind === "error"
          || outcome.kind === "appliedReadbackFailed"
          || outcome.kind === "reconnectFailed"
          || outcome.kind === "errorReconnectFailed"
        );
      }) ?? null;
      batch(() => {
        if (succeeded.size > 0) {
          editsByDevice.update((all) => {
            const nextDevice = { ...(all[id] ?? {}) };
            for (const field of succeeded) delete nextDevice[field];
            return { ...all, [id]: nextDevice };
          });
        }
        scopedResults.set({ deviceId: id, results: nextMap });
        failedScrollTarget.set(firstFailed);
      });
    } finally {
      if (token === applyToken) applying.set(false);
    }
  }

  async function reset() {
    if (!canOperate()) return;
    const id = currentDeviceId();
    batch(() => {
      ownsFieldNotice.set(false);
      failedScrollTarget.set(null);
      if (id) scopedResults.set({ deviceId: id, results: {} });
    });
    await session.reset();
  }

  function fieldOutcome(field: ConfigField): FieldOutcome | null {
    const validation = field === "name" || field === "bleName" || field === "pin"
      ? validationErrors()[field]
      : null;
    return resolveFieldOutcome(validation, currentResults()[field], session.snapshot()?.[field]);
  }

  const addressState = computed(() => resolveAddressState(session.snapshot(), session.address()));

  const suppressesGlobalNotice = () => {
    if (!ownsFieldNotice()) return false;
    const notice = session.notice();
    return notice !== null && !GLOBAL_LINK_NOTICES.has(notice);
  };

  function clearGlobalNoticeOwnership() {
    ownsFieldNotice.set(false);
  }

  return {
    draft,
    reading: () => reading(),
    applying: () => applying(),
    restarting,
    uartLocked,
    canOperate,
    canEditField,
    canApply,
    fieldOutcome,
    addressState,
    failedScrollTarget: () => failedScrollTarget(),
    suppressesGlobalNotice,
    clearGlobalNoticeOwnership,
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
