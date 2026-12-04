/**
 * [INPUT]: BT578 指令规格、传输接收字节流和异步写入函数。
 * [OUTPUT]: AT 装帧、指令副作用类型、回复拼接和单指令事务。
 * [POS]: 设备协议层。传输交付字节，页面消费完整回复。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { BT578_COMMANDS, TEST_COMMAND, validParameter, type CommandKey } from "./bt578.commands";

type Reply = { kind: "ack" } | { kind: "query"; key: CommandKey };
type Write = (frame: Uint8Array) => Promise<void>;

export type PreparedCommand = { frame: Uint8Array; reply: Reply; mutation?: "setting" | "restart" };
export type AtFailure = "invalidCommand" | "invalidParameter" | "busy" | "timeout" | "deviceError" | "writeFailed" | "disconnected";
export type AtResult = { kind: "ok"; line: string } | { kind: AtFailure };

export const RESPONSE_TIMEOUT_MS = 1500;
const MAX_REPLY_LINE = 4096;
const COMMAND_KEYS = Object.keys(BT578_COMMANDS) as CommandKey[];

export function prepareCommand(input: string): PreparedCommand | { kind: "invalidCommand" | "invalidParameter" } {
  const raw = input.trim();
  if (!/^AT(?:\+[A-Z][\x20-\x7E]*)?$/i.test(raw)) return { kind: "invalidCommand" };

  let command = raw.toUpperCase();
  let reply: Reply = { kind: "ack" };
  let mutation: PreparedCommand["mutation"];
  if (command !== TEST_COMMAND) {
    mutation = "setting";
    const key = COMMAND_KEYS.find((name) => command.slice(3).startsWith(name));
    if (key) {
      const spec = BT578_COMMANDS[key];
      const value = raw.slice(3 + key.length);
      if (!value && spec.query) {
        reply = { kind: "query", key };
        mutation = undefined;
      } else if ((value || key !== "RESET") && !validParameter(key, value)) {
        return { kind: "invalidParameter" };
      } else if ("reboots" in spec && spec.reboots) {
        mutation = "restart";
      }
      if (key === "NAME" || key === "NAMB" || key === "PIN") command = `AT+${key}${value}`;
    }
  }

  // §4.3「AT命令的结尾需附加回车换行符（CR+LF，十六进制0D0A）」。
  const frame = new TextEncoder().encode(`${command}\r\n`);
  return mutation ? { frame, reply, mutation } : { frame, reply };
}

export class ReplyLines {
  private tail = "";
  private discarding = false;

  push(bytes: Uint8Array): string[] {
    const lines: string[] = [];
    for (const byte of bytes) {
      if (byte === 0x0a) {
        if (!this.discarding) lines.push(this.tail.replace(/\r$/, ""));
        this.tail = "";
        this.discarding = false;
      } else if (!this.discarding) {
        if (this.tail.length === MAX_REPLY_LINE) {
          this.tail = "";
          this.discarding = true;
        } else {
          this.tail += String.fromCharCode(byte);
        }
      }
    }
    return lines;
  }
}

function matchReply(expected: Reply, line: string): AtResult | undefined {
  if (/^\+?ERR(?:OR)?(?:[=:].*)?$/.test(line)) return { kind: "deviceError" };
  if (expected.kind === "ack") return line === "+OK" ? { kind: "ok", line } : undefined;

  const prefix = `+${expected.key}=`;
  if (line.startsWith(prefix) && line.length > prefix.length) return { kind: "ok", line };
}

type Pending = {
  reply: Reply;
  written: boolean;
  earlyReply?: AtResult;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: AtResult) => void;
};

export class AtSession {
  private lines = new ReplyLines();
  private pending: Pending | undefined;

  execute(input: string | PreparedCommand, write: Write, timeoutMs = RESPONSE_TIMEOUT_MS): Promise<AtResult> {
    if (this.pending) return Promise.resolve({ kind: "busy" });
    const prepared = typeof input === "string" ? prepareCommand(input) : input;
    if ("kind" in prepared) return Promise.resolve(prepared);

    // 上一条指令超时后，丢弃缓冲中的残行。
    this.lines = new ReplyLines();
    return new Promise((resolve) => {
      const pending: Pending = {
        reply: prepared.reply,
        written: false,
        timer: setTimeout(() => this.finish(pending, { kind: "timeout" }), timeoutMs),
        resolve,
      };
      this.pending = pending;
      void this.transmit(pending, write, prepared.frame);
    });
  }

  receive(bytes: Uint8Array): void {
    for (const line of this.lines.push(bytes)) {
      const pending = this.pending;
      if (!pending) continue;
      const result = matchReply(pending.reply, line);
      if (!result) continue;
      if (pending.written) this.finish(pending, result);
      else pending.earlyReply ??= result;
    }
  }

  disconnect(): void {
    if (this.pending) this.finish(this.pending, { kind: "disconnected" });
    this.lines = new ReplyLines();
  }

  private async transmit(pending: Pending, write: Write, frame: Uint8Array) {
    try {
      await write(frame);
      pending.written = true;
      if (pending.earlyReply) this.finish(pending, pending.earlyReply);
    } catch {
      this.finish(pending, { kind: "writeFailed" });
    }
  }

  private finish(pending: Pending, result: AtResult) {
    if (this.pending !== pending) return;
    this.pending = undefined;
    clearTimeout(pending.timer);
    pending.resolve(result);
  }
}
