/**
 * [INPUT]: BT578 参数规格与 AT 单指令事务的匹配结果。
 * [OUTPUT]: 类型化配置快照、可写字段、查询流程及设置指令。
 * [POS]: 将 BT578 报文映射到表单值。会话负责独占传输及应用顺序。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import type { AtFailure, AtResult } from "./bt578";
import { BT578_COMMANDS, validParameter, type BaudCode, type ParityCode } from "./bt578.commands";

export type ConfigValues = {
  baud: BaudCode;
  parity: ParityCode;
  name: string;
  bleName: string;
  pin: string;
  address: string;
};

export type ConfigDiff = Readonly<Partial<Omit<ConfigValues, "address">>>;
export type ConfigField = keyof ConfigDiff;
export type ConfigReading<T> = Readonly<{ kind: "ok"; value: T; line: string }
  | { kind: AtFailure } | { kind: "invalidReply"; line: string }>;
export type ConfigSnapshot = { readonly [Field in keyof ConfigValues]: ConfigReading<ConfigValues[Field]> };

const FIELD_KEYS = {
  baud: "BAUD", parity: "UARTMODE", name: "NAME", bleName: "NAMB", pin: "PIN", address: "LADDR",
} as const;

export function settingCommand<Field extends ConfigField>(field: Field, value: ConfigValues[Field]): string | undefined {
  const key = FIELD_KEYS[field];
  const numeric = key === "BAUD" || key === "UARTMODE";
  if (typeof value !== (numeric ? "number" : "string")) return;
  const parameter = key === "UARTMODE" ? `${BT578_COMMANDS.UARTMODE.mode},${value}` : String(value);
  if (validParameter(key, parameter)) return `AT+${key}${parameter}`;
}

export async function queryConfig(exchange: (command: string) => Promise<AtResult>): Promise<ConfigSnapshot> {
  async function query<Field extends keyof ConfigValues>(
    field: Field,
    decode: (value: string) => ConfigValues[Field] | undefined,
  ): Promise<ConfigReading<ConfigValues[Field]>> {
    const key = FIELD_KEYS[field];
    const result = await exchange(`AT+${key}`);
    if (result.kind !== "ok") return result;
    const prefix = `+${key}=`;
    const value = result.line.startsWith(prefix) ? decode(result.line.slice(prefix.length)) : undefined;
    return value === undefined ? { kind: "invalidReply", line: result.line } : { ...result, value };
  }

  return {
    baud: await query("baud", (value) => validParameter("BAUD", value) ? Number(value) as BaudCode : undefined),
    parity: await query("parity", (value) => validParameter("UARTMODE", value) ? Number(value.split(",")[1]) as ParityCode : undefined),
    name: await query("name", (value) => validParameter("NAME", value) ? value : undefined),
    bleName: await query("bleName", (value) => validParameter("NAMB", value) ? value : undefined),
    pin: await query("pin", (value) => validParameter("PIN", value) ? value : undefined),
    address: await query("address", (value) => /^[0-9a-f]{12}$/i.test(value) ? value : undefined),
  };
}
