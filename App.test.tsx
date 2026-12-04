/**
 * [INPUT]: BlueAT 窗口入口、NSH 测试引擎与设备扫描样本。
 * [OUTPUT]: 设备分组、默认选择、系统语言及偏好的回归测试。
 * [POS]: 页面入口集成测试。扫描结果由 nsh/test 注入。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, open, test } from "nsh/test";

const scan = {
  "blueat-native": {
    "Transport.listDevices": async () => ({
      devices: [
        { id: "ble:ffe0", name: "Peripheral", kind: "ble", bt578: false },
        { id: "ble:bt578", name: "BT578_BLE_TEST", kind: "ble", bt578: true, rssi: -53 },
        { id: "serial:/dev/cu.BT578_SPP_TEST", name: "/dev/cu.BT578_SPP_TEST", kind: "serial", portKind: "bluetooth", bt578: true },
      ],
      serialUnavailable: false,
    }),
  },
};

test("defaults to the named BT578 BLE device and shows both device groups", async () => {
  const app = await open("./App.tsx", {
    platform: "macos",
    locale: "ja-JP",
    localeSettings: { languages: ["ja-JP", "zh-Hans-CN"] },
    modules: scan,
  });
  await app.waitFor("text:BT578_BLE_TEST");
  await app.press("id:device-select");
  await app.waitFor("text:BLE");
  await app.waitFor("text:Serial");
  await app.waitUntil(() => app.texts().some((text) => text.includes("-53 dBm")));
  await app.keyboard.press("Escape");
  await app.waitFor("text:AT log");
  await app.press("id:switch-language");
  await app.waitFor("text:AT 日志");
  expect(app.storage()["blueat.language"]).toBe("zh-CN");
});

test("prefers the system language until a saved language is present", async () => {
  const system = await open("./App.tsx", {
    platform: "macos",
    locale: "en-US",
    localeSettings: { languages: ["zh-Hans-CN"] },
    modules: scan,
  });
  await system.waitFor("text:AT 日志");

  const saved = await open("./App.tsx", {
    platform: "macos",
    locale: "zh-CN",
    storage: { "blueat.language": "en" },
    modules: scan,
  });
  await saved.waitFor("text:AT log");

  const savedChinese = await open("./App.tsx", {
    platform: "macos",
    locale: "en-US",
    storage: { "blueat.language": "zh-CN" },
    modules: scan,
  });
  await savedChinese.waitFor("text:AT 日志");
});

test("requires an explicit Windows COM choice when no BLE device is available", async () => {
  const app = await open("./App.tsx", {
    platform: "windows",
    modules: {
      "blueat-native": {
        "Transport.listDevices": async () => ({
          devices: [
            { id: "serial:COM3", name: "COM3", kind: "serial", portKind: "bluetooth", bt578: true },
            { id: "serial:COM6", name: "COM6", kind: "serial", portKind: "bluetooth", bt578: false },
          ],
          bleIssue: "poweredOff",
          serialUnavailable: false,
        }),
      },
    },
  });
  await app.waitFor("text:Select the outgoing COM port");
  await app.waitFor("text:Turn on Bluetooth, then refresh.");
  await expect(app.press("id:connect-device")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
});
