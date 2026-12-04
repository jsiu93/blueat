/**
 * [INPUT]: 本地传输 nshm、NSH 信号和 BT578 配置与指令事务。
 * [OUTPUT]: 设备选择、连接与原始日志、配置读取和写入、重启复连。
 * [POS]: 持有传输与配置快照。单一操作占用 AT 通道，重启后只复连原设备 ID。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { batch, cleanup, effect, platform, signal, untracked } from "nsh";
import { Transport, TransportSession, type BleIssue, type DeviceInfo, type TransportEvent } from "blueat-native";
import { AtSession, prepareCommand, type AtFailure, type AtResult, type PreparedCommand } from "./protocol/bt578";
import { ADDRESS_REPLY, DEFAULT_BAUD, RESET_COMMAND, TRANSPORT_PROBES, type BaudCode, type ParityCode } from "./protocol/bt578.commands";
import { queryConfig, settingCommand, type ConfigDiff, type ConfigField, type ConfigSnapshot, type ConfigValues } from "./protocol/bt578.config";
import type { LogEntry } from "./ui/console";

export { UART_FRAME, type BaudCode, type ParityCode } from "./protocol/bt578.commands";
export type { ConfigDiff, ConfigField, ConfigReading, ConfigSnapshot } from "./protocol/bt578.config";

type LinkPhase = "idle" | "opening" | "handshaking" | "connected" | "closing";
export type Link = LinkPhase | "restarting";
type Notice = AtFailure | "scanFailed" | "openFailed" | "handshakeTimeout" | "linkLost" | "reconnectFailed";
export type RecoveryResult = { kind: "reconnected"; snapshot: ConfigSnapshot } | { kind: "reconnectFailed" };
/** 指令结果以设备应答为准。重启后的复连结果随指令结果返回。 */
export type SettingResult = AtResult & { recovery?: RecoveryResult };
export type ConfigApplyResult = {
  field: ConfigField;
  result: SettingResult | { kind: "unchanged" | "valueUnavailable" | "notApplied" };
};

type DeviceSession = Pick<TransportSession, "onEvent" | "open" | "close" | "write" | "dispose">;
type Connection = {
  transport: DeviceSession;
  device: DeviceInfo;
  protocol: AtSession;
  stop: () => void;
  handshakeSent: boolean;
};

const LOG_LIMIT = 2000;
const APPLY_ORDER = ["name", "bleName", "pin", "baud", "parity"] as const satisfies readonly ConfigField[];
export const RECONNECT_BACKOFF_MS = [500, 1000, 2000] as const;

function failure(kind: AtFailure): AtResult {
  return { kind };
}

function mayHaveRun(result: AtResult): boolean {
  return result.kind === "ok" || result.kind === "timeout"
    || result.kind === "disconnected" || result.kind === "writeFailed";
}

function wireText(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => {
    switch (byte) {
      case 0x0d: return "\\r";
      case 0x0a: return "\\n";
      case 0x5c: return "\\\\";
      default: return byte >= 0x20 && byte <= 0x7e
        ? String.fromCharCode(byte)
        : `\\x${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }).join("");
}

function timestamp() {
  const now = new Date();
  const clock = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0"));
  return `${clock.join(":")}.${String(now.getMilliseconds()).padStart(3, "0")}`;
}

export function createTerminalSession(createTransport: () => DeviceSession = () => new TransportSession()) {
  const devices = signal<DeviceInfo[]>([]);
  const selected = signal<string | null>(null);
  const phase = signal<LinkPhase>("idle");
  const restartTarget = signal<DeviceInfo | null>(null);
  const link = (): Link => restartTarget() ? "restarting" : phase();
  const scanning = signal(false);
  const scanIssue = signal<BleIssue | "serial" | null>(null);
  const waiting = signal(false);
  const notice = signal<Notice | null>(null);
  const reply = signal<string | null>(null);
  const address = signal<string | null>(null);
  const snapshot = signal<ConfigSnapshot | null>(null);
  const entries = signal<LogEntry[]>([]);
  let connection: Connection | undefined;
  let scanRequest: Promise<DeviceInfo[]> | undefined;
  let manualSelection = false;
  let disposed = false;
  let nextLogId = 0;

  function reconcileDevice(available: DeviceInfo[]) {
    if (manualSelection && available.some((device) => device.id === selected())) return;
    manualSelection = false;
    const bluetooth = available.filter((device) => device.kind === "ble");
    const preferred = bluetooth.find((device) => device.bt578) ?? bluetooth[0];
    // Windows 配对会暴露两个 COM 口，用户按系统蓝牙设置选传出端口。
    const serial = platform.os === "windows" ? undefined
      : available.find((device) => device.bt578) ?? available[0];
    selected.set((preferred ?? serial)?.id ?? null);
  }

  function selectedDevice() {
    const target = restartTarget();
    if (target) return target;
    const active = phase() === "idle" ? undefined : connection?.device;
    return active ?? devices().find((device) => device.id === selected());
  }

  function refresh(): Promise<DeviceInfo[]> {
    if (scanRequest) return scanRequest;
    if (disposed) return Promise.resolve([]);
    batch(() => {
      scanning.set(true);
      scanIssue.set(null);
      if (notice() === "scanFailed") notice.set(null);
    });
    scanRequest = Promise.resolve().then(async () => {
      try {
        const result = await Transport.listDevices();
        if (disposed) return [];
        batch(() => {
          devices.set(result.devices);
          scanIssue.set(result.bleIssue ?? (result.serialUnavailable ? "serial" : null));
          if (!restartTarget() && result.bleIssue && result.serialUnavailable) notice.set("scanFailed");
          if (link() === "idle") reconcileDevice(result.devices);
        });
        return result.devices;
      } catch {
        if (!disposed && !restartTarget()) notice.set("scanFailed");
        return [];
      }
    }).finally(() => {
      scanRequest = undefined;
      if (!disposed) scanning.set(false);
    });
    return scanRequest;
  }

  function selectDevice(id: string | null) {
    if (link() !== "idle" || !devices().some((device) => device.id === id)) return;
    manualSelection = true;
    selected.set(id);
  }

  function detach(current: Connection, nextNotice: Notice | null) {
    if (connection !== current) return;
    connection = undefined;
    current.stop();
    current.protocol.disconnect();
    current.transport.dispose();
    batch(() => {
      phase.set("idle");
      reply.set(null);
      address.set(null);
      snapshot.set(null);
      if (!restartTarget()) {
        notice.set(nextNotice);
        reconcileDevice(devices());
      }
    });
  }

  function hear(transport: DeviceSession, event: TransportEvent) {
    const current = connection;
    const state = phase();
    if (!current || current.transport !== transport || state === "closing") return;
    if (event.kind === "disconnect") {
      detach(current, "linkLost");
    } else if (event.bytes) {
      const entry: LogEntry = {
        id: nextLogId++,
        time: timestamp(),
        direction: event.kind === "tx" ? "TX" : "RX",
        bytes: wireText(event.bytes),
      };
      entries.update((log) => [...log.slice(Math.max(0, log.length - LOG_LIMIT + 1)), entry]);
      // 驱动在转交对应 RX 之前投递完整帧的 TX。握手从此标记开始接收。
      if (event.kind === "tx" && state === "handshaking") current.handshakeSent = true;
      if (event.kind === "rx" && (state === "connected" || (state === "handshaking" && current.handshakeSent))) {
        current.protocol.receive(event.bytes);
      }
    }
  }

  async function connect() {
    const device = selectedDevice();
    if (!device || link() !== "idle" || waiting() || disposed) return;
    await openDevice(device);
  }

  async function openDevice(device: DeviceInfo): Promise<Connection | undefined> {
    const transport = createTransport();
    const current: Connection = {
      transport,
      device,
      protocol: new AtSession(),
      stop: transport.onEvent((event) => hear(transport, event)),
      handshakeSent: false,
    };
    connection = current;
    batch(() => {
      phase.set("opening");
      notice.set(null);
      reply.set(null);
      address.set(null);
    });
    try {
      await transport.open(device.kind, device.id, device.kind === "serial" ? DEFAULT_BAUD : null);
    } catch {
      detach(current, "openFailed");
      return;
    }
    if (connection !== current) return;
    phase.set("handshaking");

    for (const command of TRANSPORT_PROBES[device.kind].handshake) {
      current.handshakeSent = false;
      const result = await exchange(current, command);
      if (connection !== current || phase() !== "handshaking") return;

      if (result.kind === "ok") {
        batch(() => {
          phase.set("connected");
          reply.set(result.line);
          if (result.line.startsWith(ADDRESS_REPLY)) address.set(result.line.slice(ADDRESS_REPLY.length));
        });
        return current;
      }
      if (result.kind !== "timeout") {
        await closeConnection(current, result.kind);
        return;
      }
    }
    await closeConnection(current, "handshakeTimeout");
  }

  async function closeConnection(current: Connection, nextNotice: Notice | null) {
    batch(() => {
      phase.set("closing");
      notice.set(null);
      reply.set(null);
      address.set(null);
      snapshot.set(null);
    });
    current.protocol.disconnect();
    try {
      await current.transport.close();
    } catch {
      nextNotice ??= "linkLost";
    }
    detach(current, nextNotice);
  }

  async function disconnect() {
    const current = connection;
    const state = link();
    if (!current || (state !== "connected" && state !== "handshaking")) return;
    await closeConnection(current, null);
  }

  function exchange(current: Connection, command: string | PreparedCommand): Promise<AtResult> {
    if (connection !== current || phase() === "closing") return Promise.resolve(failure("disconnected"));
    return current.protocol.execute(command, (frame) => current.transport.write(frame));
  }

  async function operate<T>(work: (current: Connection) => Promise<T>, rejected: (error: AtFailure) => T | Promise<T>): Promise<T> {
    if (waiting()) return rejected("busy");
    const current = connection;
    if (!current || link() !== "connected" || disposed) return rejected("disconnected");
    batch(() => {
      waiting.set(true);
      notice.set(null);
      reply.set(null);
    });
    try {
      return await work(current);
    } finally {
      if (!disposed) waiting.set(false);
    }
  }

  function showResult(current: Connection, result: SettingResult): SettingResult {
    if (disposed || (!result.recovery && (connection !== current || phase() !== "connected"))) return result;
    batch(() => {
      if (result.recovery?.kind === "reconnectFailed") notice.set("reconnectFailed");
      else if (result.kind !== "ok") notice.set(result.kind);
      reply.set(result.kind === "ok" ? result.line : null);
    });
    return result;
  }

  async function send(command: string): Promise<SettingResult> {
    return operate(async (current) => {
      const prepared = prepareCommand(command);
      if ("kind" in prepared) return showResult(current, prepared);
      if (prepared.mutation === "restart") return showResult(current, await restart(current, prepared));
      const result = await exchange(current, prepared);
      if (prepared.mutation && connection === current && mayHaveRun(result)) snapshot.set(null);
      return showResult(current, result);
    }, failure);
  }

  function test() {
    if (connection) return send(TRANSPORT_PROBES[connection.device.kind].test);
  }

  async function readSnapshot(current: Connection): Promise<ConfigSnapshot> {
    const result = await queryConfig((command) => exchange(current, command));
    if (connection === current && phase() === "connected") {
      batch(() => {
        snapshot.set(result);
        if (result.address.kind === "ok") address.set(result.address.value);
      });
    }
    return result;
  }

  /** 串行读取六项，保留每项的值或失败原因。 */
  function readAll(): Promise<ConfigSnapshot> {
    return operate(readSnapshot, (error) => queryConfig(async () => failure(error)));
  }

  async function recover(device: DeviceInfo): Promise<RecoveryResult> {
    for (const delay of RECONNECT_BACKOFF_MS) {
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
      if (disposed) break;
      const available = await refresh();
      if (disposed) break;
      const match = available.find((entry) => entry.id === device.id && entry.kind === device.kind);
      if (!match) continue;
      const reopened = await openDevice(match);
      if (!reopened) continue;
      const refreshed = await readSnapshot(reopened);
      if (connection === reopened) return { kind: "reconnected", snapshot: refreshed };
    }
    return { kind: "reconnectFailed" };
  }

  async function restart(current: Connection, command: string | PreparedCommand): Promise<SettingResult> {
    if (connection !== current || phase() !== "connected") return failure("disconnected");
    restartTarget.set(current.device);
    try {
      const result = await exchange(current, command);
      if (!mayHaveRun(result) || disposed) return result;
      // 应答可能随重启丢失。复连可以恢复快照，指令结果仍以 +OK 为准。
      if (connection === current) await closeConnection(current, null);
      return { ...result, recovery: await recover(current.device) };
    } finally {
      if (!disposed) {
        batch(() => {
          if (phase() === "idle" && !devices().some((device) => device.id === current.device.id)) selected.set(null);
          restartTarget.set(null);
        });
      }
    }
  }

  async function writeSetting<Field extends ConfigField>(
    current: Connection, field: Field, value: ConfigValues[Field], command: string,
  ): Promise<SettingResult> {
    if (field === "parity") return showResult(current, await restart(current, command));
    const result = await exchange(current, command);
    const prior = snapshot();
    if (prior && connection === current && mayHaveRun(result)) {
      const reading = result.kind === "ok" ? { ...result, value } : result;
      snapshot.set({ ...prior, [field]: reading });
    }
    return showResult(current, result);
  }

  function set<Field extends ConfigField>(field: Field, value: ConfigValues[Field]): Promise<SettingResult> {
    const command = settingCommand(field, value);
    if (!command) return Promise.resolve(failure("invalidParameter"));
    return operate((current) => writeSetting(current, field, value, command), failure);
  }

  /** 按当前快照筛选变更。一次变更失败后暂停其余写入。 */
  function applyConfig(diff: ConfigDiff): Promise<readonly ConfigApplyResult[]> {
    const requested = APPLY_ORDER.flatMap((field) => {
      const value = diff[field];
      return value === undefined ? [] : [{ field, value }];
    });
    if (requested.length === 0) return Promise.resolve([]);
    return operate(async (current) => {
      const before = snapshot();
      const applied: ConfigApplyResult[] = [];
      let failed = false;
      for (const { field, value } of requested) {
        const prior = before?.[field];
        const command = settingCommand(field, value);
        let result: ConfigApplyResult["result"];
        if (!command) result = failure("invalidParameter");
        else if (prior?.kind === "ok" && prior.value === value) result = { kind: "unchanged" };
        else if (failed) result = { kind: "notApplied" };
        else if (prior?.kind !== "ok") result = { kind: "valueUnavailable" };
        else result = await writeSetting(current, field, value, command);
        failed ||= result.kind !== "ok" && result.kind !== "unchanged";
        applied.push({ field, result });
      }
      return applied;
    }, (error) => requested.map(({ field }) => ({ field, result: failure(error) })));
  }

  effect(() => { void untracked(refresh); });
  cleanup(() => {
    disposed = true;
    const current = connection;
    connection = undefined;
    if (current) {
      current.stop();
      current.protocol.disconnect();
      current.transport.dispose();
    }
  });

  return {
    devices: () => devices(), selected: () => selected(), selectedDevice, link,
    scanning: () => scanning(), scanIssue: () => scanIssue(), address: () => address(),
    waiting: () => waiting(), notice: () => notice(), reply: () => reply(), entries: () => entries(),
    refresh, selectDevice, connect, disconnect, send, test,
    /** 当前连接的配置快照。每次打开连接后由查询建立。 */
    snapshot: () => snapshot(),
    readAll, applyConfig,
    /** 波特率代号为 2 至 8。 */
    setBaud: (code: BaudCode) => set("baud", code),
    /** 设置串口校验方式，然后等待重启复连。 */
    setParity: (code: ParityCode) => set("parity", code),
    /** 设置 SPP 广播名称。 */
    setName: (name: string) => set("name", name),
    /** 设置 BLE 广播名称。 */
    setBleName: (name: string) => set("bleName", name),
    /** 设置 SPP 配对密码。 */
    setPin: (pin: string) => set("pin", pin),
    /** 重启适配器，然后等待复连。 */
    reset: () => send(RESET_COMMAND),
  };
}

export type TerminalSession = ReturnType<typeof createTerminalSession>;
