/**
 * [INPUT]: BT578 装帧、回复行拼接、事务和 nsh/test。
 * [OUTPUT]: 指令边界、副作用类型、超时及回复匹配的回归测试。
 * [POS]: 协议层测试，从字节接口驱动独立事务。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, test } from "nsh/test";
import { AtSession, prepareCommand, ReplyLines, RESPONSE_TIMEOUT_MS } from "./bt578";

const bytes = (text: string) => new TextEncoder().encode(text);
const write = async () => {};

test("normalizes case and writes one CRLF", () => {
  for (const input of ["at", "at\r", "at\n", "at\r\n"]) {
    expect(prepareCommand(input)).toEqual({ frame: bytes("AT\r\n"), reply: { kind: "ack" } });
  }
  expect(prepareCommand("AT\r\nAT+RESET")).toEqual({ kind: "invalidCommand" });
});

test("checks the documented setter limits", () => {
  for (const input of ["AT+BAUD2", "AT+BAUD8", "AT+UARTMODE0,2", "at+nameunit/1-a", "AT+NAMBABC", "AT+PINA2B4", "AT+RESET"]) {
    expect(prepareCommand(input)).toMatchObject({ reply: { kind: "ack" } });
  }
  for (const input of ["AT+BAUD1", "AT+BAUD9", "AT+UARTMODE1,0", "AT+UARTMODE0,3", "AT+NAMEBAD NAME", "AT+NAMB1234567890123456789", "AT+PIN12", "AT+LADDR1", "AT+RESET1"]) {
    expect(prepareCommand(input)).toEqual({ kind: "invalidParameter" });
  }
});

test("preserves NAME, NAMB and PIN parameters while normalizing the command header", () => {
  for (const [input, wire] of [
    ["at+nameBT578_SPP_aB", "AT+NAMEBT578_SPP_aB"],
    ["At+NaMbLab_Alpha-1", "AT+NAMBLab_Alpha-1"],
    ["at+pina2Bc", "AT+PINa2Bc"],
  ]) {
    expect(prepareCommand(input)).toEqual({ frame: bytes(`${wire}\r\n`), reply: { kind: "ack" }, mutation: "setting" });
  }
});

test("identifies UARTMODE setters and RESET as restart commands", () => {
  expect(prepareCommand("AT+UARTMODE")).toEqual({ frame: bytes("AT+UARTMODE\r\n"), reply: { kind: "query", key: "UARTMODE" } });
  for (const command of ["AT+UARTMODE0,1", "at+reset"]) {
    expect(prepareCommand(command)).toMatchObject({ mutation: "restart", reply: { kind: "ack" } });
  }
});

test("reassembles CRLF and LF lines across reads", () => {
  const lines = new ReplyLines();
  expect(lines.push(bytes("+O"))).toEqual([]);
  expect(lines.push(bytes("K\r"))).toEqual([]);
  expect(lines.push(bytes("\n+BAUD=4\n+NA"))).toEqual(["+OK", "+BAUD=4"]);
  expect(lines.push(bytes("ME=BT578_SPP_0B8A\r\n"))).toEqual(["+NAME=BT578_SPP_0B8A"]);
});

test("requires +OK for a setter and the exact query key for a read", async () => {
  const session = new AtSession();
  const set = session.execute("AT+BAUD4", write);
  session.receive(bytes("+BAUD=4\r\n+OK\r\n"));
  expect(await set).toEqual({ kind: "ok", line: "+OK" });

  const read = session.execute("at+baud", write);
  session.receive(bytes("+OK\r\n+PIN=1234\n+BAUD=\n+BA"));
  session.receive(bytes("UD=4\n"));
  expect(await read).toEqual({ kind: "ok", line: "+BAUD=4" });
});

test("times out and accepts a fresh command afterward", async () => {
  const session = new AtSession();
  expect(RESPONSE_TIMEOUT_MS).toBe(1500);
  const pending = session.execute("AT", write, 20);
  expect(await session.execute("AT+BAUD", write)).toEqual({ kind: "busy" });
  expect(await pending).toEqual({ kind: "timeout" });
  const next = session.execute("AT", write);
  session.receive(bytes("+OK\n"));
  expect(await next).toEqual({ kind: "ok", line: "+OK" });
});

test("disconnect clears a partial line and interrupts a pending command", async () => {
  const session = new AtSession();
  const pending = session.execute("AT", write);
  session.receive(bytes("+O"));
  session.disconnect();
  expect(await pending).toEqual({ kind: "disconnected" });

  const next = session.execute("AT", write);
  session.receive(bytes("K\n+ERROR\n+OK\n"));
  expect(await next).toEqual({ kind: "deviceError" });
});

test("a failed write takes precedence over an early reply", async () => {
  const session = new AtSession();
  const result = session.execute("AT", async () => { throw new Error("offline"); });
  session.receive(bytes("+OK\n"));
  expect(await result).toEqual({ kind: "writeFailed" });
});
