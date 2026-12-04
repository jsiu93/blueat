/**
 * [INPUT]: en.ts 的消息键类型及 BT578 连接和配置术语。
 * [OUTPUT]: 简体中文界面语料。
 * [POS]: 中文系统与手动选择简体中文时使用的语言包。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import type { Messages } from "./en";

export const zhCN: Messages = {
  title: "BlueAT",
  deviceLabel: "设备",
  chooseDevice: "选择设备",
  chooseOutgoing: "选择传出 COM 口",
  noDevices: "未发现设备",
  deviceGroup: { ble: "BLE", serial: "串口" },
  bleOption: (name, rssi) => rssi == null ? name : `${name}  ·  ${rssi} dBm`,
  portOption: (path, kind) => `${path}  ·  ${kind}`,
  portKind: { bluetooth: "蓝牙", usb: "USB", pci: "PCI", unknown: "串口", bt578: "BT578 SPP" },
  refresh: "刷新",
  scanning: "扫描中…",
  connect: "连接",
  disconnect: "断开",
  link: {
    idle: "未连接",
    opening: "正在连接…",
    handshaking: "等待 AT 应答…",
    connected: "已连接",
    closing: "正在断开…",
    restarting: "重启中…",
  },
  nextLanguage: "English",
  switchLanguage: "切换至英文",
  languageSaveFailed: "保存语言偏好失败。",
  addressLabel: "设备地址",
  logTitle: "AT 日志",
  logEmpty: "暂无收发记录",
  commandLabel: "AT 指令",
  commandHint: "AT+BAUD",
  send: "发送",
  test: "测试 AT",
  waiting: "等待回复…",
  scanFailed: "扫描设备失败。请刷新重试。",
  scanIssue: {
    missingUsageDescription: "当前宿主缺少蓝牙用途声明。请打开打包的应用使用 BLE。",
    permission: "请在系统设置中允许访问蓝牙，然后刷新。",
    poweredOff: "请打开蓝牙，然后刷新。",
    unavailable: "扫描 BLE 设备失败。请检查蓝牙后刷新。",
    serial: "枚举串口失败。请刷新重试。",
  },
  openFailed: "打开设备失败。请检查适配器并关闭正在使用它的应用。",
  handshakeTimeout: "BT578 未应答。请检查适配器后重新连接。",
  linkLost: "设备已断开。请检查适配器后重新连接。",
  reconnectFailed: "重启后复连失败。请刷新并选择适配器。",
  configStatus: { unchanged: "无变化" },
  errors: {
    invalidCommand: "请输入一条 AT 指令。",
    invalidParameter: "请对照 BT578 说明书第 4.3 节检查指令参数。",
    busy: "请等当前指令收到回复后再发送。",
    timeout: "1.5 秒内未收到回复。请检查所选设备。",
    deviceError: "适配器返回错误。请查看日志中的回复。",
    writeFailed: "发送指令失败。请检查连接。",
    disconnected: "收到回复前，设备已断开。",
    invalidReply: "适配器返回了无效值。请查看日志中的回复。",
    valueUnavailable: "请读取当前值后再应用此项。",
    notApplied: "前一项应用失败。请读取当前值后重试。",
  },
};
