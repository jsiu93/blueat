/**
 * [INPUT]: 调试页的设备扫描、连接生命周期和配置结果。
 * [OUTPUT]: 英文语料和各语言共用的 Messages 类型。
 * [POS]: 非中文系统的默认语料。页面通过语言偏好读取。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

export const en = {
  title: "BlueAT",
  deviceLabel: "Device",
  chooseDevice: "Select a device",
  chooseOutgoing: "Select the outgoing COM port",
  noDevices: "No devices found",
  deviceGroup: { ble: "BLE", serial: "Serial" },
  bleOption: (name: string, rssi?: number | null) => rssi == null ? name : `${name}  ·  ${rssi} dBm`,
  portOption: (path: string, kind: string) => `${path}  ·  ${kind}`,
  portKind: { bluetooth: "Bluetooth", usb: "USB", pci: "PCI", unknown: "Serial", bt578: "BT578 SPP" },
  refresh: "Refresh",
  scanning: "Scanning…",
  connect: "Connect",
  disconnect: "Disconnect",
  link: {
    idle: "Disconnected",
    opening: "Connecting…",
    handshaking: "Awaiting AT reply…",
    connected: "Connected",
    closing: "Disconnecting…",
    restarting: "Restarting…",
  },
  nextLanguage: "中文",
  switchLanguage: "Switch language to Simplified Chinese",
  languageSaveFailed: "Couldn’t save the language preference.",
  addressLabel: "Device address",
  logTitle: "AT log",
  logEmpty: "No traffic yet",
  commandLabel: "AT command",
  commandHint: "AT+BAUD",
  send: "Send",
  test: "Test AT",
  waiting: "Waiting for a reply…",
  scanFailed: "Couldn’t scan for devices. Refresh to try again.",
  scanIssue: {
    missingUsageDescription: "This host lacks the Bluetooth usage description. Open the packaged app for BLE.",
    permission: "Allow Bluetooth access in System Settings, then refresh.",
    poweredOff: "Turn on Bluetooth, then refresh.",
    unavailable: "Couldn’t scan for BLE devices. Check Bluetooth and refresh.",
    serial: "Couldn’t list serial ports. Refresh to try again.",
  },
  openFailed: "Couldn’t open the device. Check the adapter and close other apps using it.",
  handshakeTimeout: "BT578 did not reply. Check the adapter and reconnect.",
  linkLost: "The device disconnected. Check the adapter and reconnect.",
  reconnectFailed: "Couldn’t reconnect after restart. Refresh and select the adapter.",
  configStatus: { unchanged: "Unchanged" },
  errors: {
    invalidCommand: "Enter one AT command.",
    invalidParameter: "Check the command parameters in section 4.3 of the BT578 manual.",
    busy: "Wait for the current reply before sending another command.",
    timeout: "No reply within 1.5 seconds. Check the selected device.",
    deviceError: "The adapter returned an error. Check the reply in the log.",
    writeFailed: "Couldn’t send the command. Check the connection.",
    disconnected: "The device disconnected before the reply arrived.",
    invalidReply: "The adapter returned an invalid value. Check the reply in the log.",
    valueUnavailable: "Read the current value before applying this change.",
    notApplied: "An earlier change failed. Read the current values before retrying.",
  },
};

export type Messages = typeof en;
