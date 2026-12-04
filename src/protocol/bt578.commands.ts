/**
 * [INPUT]: 水木行《BT578 V3 使用说明书》V2.0 第 2.2、4.2、4.3 节。
 * [OUTPUT]: BT578 指令规格、参数校验、固定帧参数和握手顺序。
 * [POS]: 协议层的设备规格。手动指令与类型化配置共用校验。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

// §4.2「两个字母的\"AT\"」，返回「+OK」。
export const TEST_COMMAND = "AT";
export const ADDRESS_COMMAND = "AT+LADDR";
export const ADDRESS_REPLY = "+LADDR=";
export const RESET_COMMAND = "AT+RESET";

// BLE 真机探针收到 +LADDR=，单独 AT 收到 0 条通知。
// 有线串口按 §4.2 先等 +OK。串口超时后改发已在 BLE 验证的查询。
// 证据见 .handoff/probe-ble-report.md，SPP 路径仍需可用链路验证。
export const TRANSPORT_PROBES = {
  ble: { handshake: [ADDRESS_COMMAND, ADDRESS_COMMAND], test: ADDRESS_COMMAND },
  serial: { handshake: [TEST_COMMAND, ADDRESS_COMMAND], test: TEST_COMMAND },
} as const;

// §2.2「串口波特率：9600bps」「数据位和停止位固定为8位和1位」。
export const DEFAULT_BAUD = 9600;
export const UART_FRAME = Object.freeze({ dataBits: 8, stopBits: 1 } as const);

// 真机出厂名含下划线。写入后的名称和 PIN 大小写待真机确认。
const name = { maxLength: 18, characters: /^[A-Za-z0-9_/-]+$/ };

export const BT578_COMMANDS = {
  // §4.3「查询格式：AT+BAUD 返回信息如：+BAUD=4」；「修改格式：AT+BAUDn」。
  BAUD: { query: true, rates: { 2: 2400, 3: 4800, 4: 9600, 5: 19200, 6: 38400, 7: 57600, 8: 115200 } },
  // §4.3「修改格式：AT+NAMExxxxxx，xxxxxx为蓝牙SPP名称，不要超过18个字符」。
  // §4.3「蓝牙名称可由字母、数字、横杠或斜杠组成。」查询返回如 +NAME=BT578_SPP_0B8A。
  NAME: { query: true, ...name },
  // §4.3「修改格式：AT+NAMBxxxxxx，xxxxxx为蓝牙BLE名称，不要超过18个字符」。
  // §4.3「查询格式：AT+NAMB，返回信息如：+NAMB=BT578_BLE_7700」。
  NAMB: { query: true, ...name },
  // §4.3「修改格式：AT+PINxxxx，xxxx为4位蓝牙配对密码。」查询返回如 +PIN=1234。
  // §4.3「配对密码可由4位数字或字母组成，出厂默认是1234。」
  PIN: { query: true, length: 4, characters: /^[A-Za-z0-9]+$/, factoryValue: "1234" },
  // §4.3「查询格式：AT+LADDR 返回信息如：+LADDR=C76C14250B37」。
  LADDR: { query: true, readonly: true },
  // §4.3「查询格式：AT+UARTMODE 返回信息如：+UARTMODE=0,0」。
  // §4.3「修改格式：AT+UARTMODEm,n，代号m固定为0，代号n代表校验方式。」
  // §4.3「n=0:None(无校验，出厂默认)； n=1:Odd(奇校验)； n=2:Even(偶校验)」。
  // §4.3「修改校验方式后适配器会自动重启。」
  UARTMODE: { query: true, mode: 0, parity: { 0: "None", 1: "Odd", 2: "Even" }, reboots: true },
  // §4.3「命令格式：AT+RESET，建议AT命令设置完成后重新启动适配器。」
  RESET: { query: false, reboots: true },
} as const;

export type CommandKey = keyof typeof BT578_COMMANDS;
export type BaudCode = keyof typeof BT578_COMMANDS.BAUD.rates;
export type ParityCode = keyof typeof BT578_COMMANDS.UARTMODE.parity;

export function validParameter(key: CommandKey, value: string): boolean {
  switch (key) {
    case "BAUD":
      return Object.hasOwn(BT578_COMMANDS.BAUD.rates, value);
    case "UARTMODE": {
      const { mode, parity } = BT578_COMMANDS.UARTMODE;
      return Object.keys(parity).some((code) => value === `${mode},${code}`);
    }
    case "NAME":
    case "NAMB": {
      const { characters, maxLength } = BT578_COMMANDS[key];
      return value.length <= maxLength && characters.test(value);
    }
    case "PIN": {
      const { characters, length } = BT578_COMMANDS.PIN;
      return value.length === length && characters.test(value);
    }
    case "LADDR":
    case "RESET":
      return false;
  }
}
