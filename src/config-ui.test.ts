/**
 * [INPUT]: 界面测试宿主 config-ui.test-app.tsx、NSH 测试驱动与模拟设备扫描样本。
 * [OUTPUT]: 表单差异启用、即时校验、逐项应用反馈、重启确认与禁用、意图清空和响应式布局测试。
 * [POS]: Phase 2B 界面交互回归套件。驱动真实 TerminalWorkspace 与 ConfigPanel。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, open, test } from "nsh/test";
import { RECONNECT_BACKOFF_MS } from "./terminal-session";

const device = { id: "ble:bt578", name: "BT578_BLE_1A51", kind: "ble", bt578: true, rssi: -55 } as const;

async function openConnected(options?: { afterScan?: (attempt: number) => (typeof device)[]; width?: number; height?: number }) {
  let scans = 0;
  const app = await open("./config-ui.test-app.tsx", {
    platform: "macos",
    locale: "en-US",
    width: options?.width ?? 780,
    height: options?.height ?? 510,
    clock: {},
    modules: {
      "blueat-native": {
        "Transport.listDevices": async () => ({
          devices: scans++ === 0 ? [device] : (options?.afterScan ? options.afterScan(scans - 1) : [device]),
          serialUnavailable: false,
        }),
      },
    },
  });
  await app.waitFor("text:BT578_BLE_1A51");
  return app;
}

test("enforces diff-only apply, baud dropdown selection, and instant field validation", async () => {
  const app = await openConnected();

  expect(app.enabled("id:read-config")).toBe(false);
  expect(app.enabled("id:apply-config")).toBe(false);
  expect(app.enabled("id:restart-adapter")).toBe(false);
  expect(app.texts()).toContain("Data 8 · Stop 1");

  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  expect(app.enabled("id:read-config")).toBe(true);
  expect(app.enabled("id:apply-config")).toBe(false);

  await app.press("id:read-config");
  await app.waitFor("text:115200");
  expect(app.value("id:input-spp-name")).toBe("Original_SPP");
  expect(app.value("id:input-ble-name")).toBe("Original_BLE");
  expect(app.value("id:input-pin")).toBe("1234");
  expect(app.enabled("id:apply-config")).toBe(false);

  // 非法名称立即提示并禁用应用
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "bad name");
  await app.waitFor("text:Use letters, digits, -, / or _.");
  expect(app.enabled("id:apply-config")).toBe(false);

  // 超长 BLE 名称与非法 PIN 立即报错
  await app.clear("id:input-ble-name");
  await app.type("id:input-ble-name", "1234567890123456789");
  await app.waitFor("text:Use at most 18 characters.");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "12");
  await app.waitFor("text:Enter 4 letters or digits.");
  expect(app.enabled("id:apply-config")).toBe(false);

  // 修正全部字段并经波特率下拉选择 57600
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "Original_SPP");
  await app.clear("id:input-ble-name");
  await app.type("id:input-ble-name", "Original_BLE");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "1234");
  expect(app.enabled("id:apply-config")).toBe(false);

  await app.press("id:baud-select");
  await app.waitFor("text:57600");
  await app.press("text:57600");
  await app.waitUntil(() => app.enabled("id:apply-config"));

  // 切回原值后禁用应用
  await app.press("id:baud-select");
  await app.press("text:115200");
  await app.waitUntil(() => !app.enabled("id:apply-config"));
});

test("shows per-field applied, error, and notApplied feedback from applyConfig", async () => {
  const app = await openConnected();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.press("id:fixture-reject-pin");
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "BlueAT/Lab");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "00a1");
  await app.press("id:baud-select");
  await app.press("text:57600");

  expect(app.enabled("id:apply-config")).toBe(true);
  await app.press("id:apply-config");

  await app.waitFor("id:status-name");
  expect(app.texts()).toContain("Applied");
  expect(app.texts()).toContain("The adapter returned an error. Check the reply in the log.");
  expect(app.texts()).toContain("Not applied");
  // 失败项与未执行项保留用户输入
  expect(app.value("id:input-pin")).toBe("00a1");
  expect(app.texts()).toContain("57600");
});

test("disables parameters during parity restart and refreshes snapshot after reconnect", async () => {
  const app = await openConnected();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.press("id:parity-even");
  expect(app.enabled("id:apply-config")).toBe(true);
  await app.press("id:apply-config");

  await app.waitFor("id:restarting-notice");
  expect(app.texts()).toContain("Restarting and reconnecting…");
  expect(app.enabled("id:read-config")).toBe(false);
  expect(app.enabled("id:test-at")).toBe(false);
  expect(app.enabled("id:apply-config")).toBe(false);
  expect(app.enabled("id:restart-adapter")).toBe(false);
  expect(app.accessibility("label:Baud rate")?.disabled).toBe(true);
  expect(app.enabled("id:parity-none")).toBe(false);
  expect(app.enabled("id:input-spp-name")).toBe(false);
  expect(app.enabled("id:input-ble-name")).toBe(false);
  expect(app.enabled("id:input-pin")).toBe(false);

  await app.wait(RECONNECT_BACKOFF_MS[0]);
  await app.waitFor("text:Connected");
  await app.waitUntil(() => !app.shows("id:restarting-notice"));
  expect(app.enabled("id:read-config")).toBe(true);
  expect(app.enabled("id:input-spp-name")).toBe(true);
  expect(app.texts()).toContain("Applied");
  expect(app.accessibility("id:parity-even")?.checked).toBe("true");
});

test("requires confirmation before restart and reports reconnect failure", async () => {
  const app = await openConnected({ afterScan: () => [] });
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  // 取消确认不触发重启
  app.onDialog(() => "Cancel");
  await app.press("id:restart-adapter");
  expect(app.dialogs().length).toBe(1);
  expect(app.dialogs()[0].title).toBe("Restart adapter?");
  expect(app.shows("id:restarting-notice")).toBe(false);
  expect(app.texts()).toContain("Connected");

  // 确认后进入重启并最终展示复连失败错误
  app.onDialog(() => "Restart");
  await app.press("id:restart-adapter");
  await app.waitFor("id:restarting-notice");
  expect(app.enabled("id:read-config")).toBe(false);

  for (const delay of RECONNECT_BACKOFF_MS) {
    await app.wait(delay);
  }
  await app.waitFor("text:Couldn’t reconnect after restart. Refresh and select the adapter.");
  expect(app.texts()).toContain("Disconnected");
  expect(app.shows("id:restarting-notice")).toBe(false);
});

test("reveals clear log on hover and preserves draft edits across responsive resize", async () => {
  const app = await openConnected();
  expect(app.shows("id:workspace-split")).toBe(true);
  expect(app.shows("id:clear-log")).toBe(false);

  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.waitFor("id:clear-log-wrap");
  expect(app.viewStyle("id:clear-log-wrap")?.opacity).toBe(0);

  await app.hover("id:log-section");
  await app.waitUntil(() => app.viewStyle("id:clear-log-wrap")?.opacity === 1);
  await app.press("id:clear-log");
  await app.waitFor("text:No traffic yet");
  expect(app.shows("id:clear-log")).toBe(false);

  // 手动指令发送后日志重新显示
  await app.type("id:command-input", "AT+BAUD");
  await app.press("id:send-command");
  await app.waitFor("text:+BAUD=8\\r\\n");

  // 窄窗口切换到上下堆叠并保留草稿
  await app.press("id:read-config");
  await app.waitFor("text:115200");
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "Kept_Draft");
  await app.setViewport(600, 360);
  await app.waitFor("id:workspace-stacked");
  expect(app.value("id:input-spp-name")).toBe("Kept_Draft");
});

test("supports keyboard navigation on parity group and focus-revealed clear log", async () => {
  const app = await openConnected();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  // 聚焦日志区指令输入框时按意图显现清空按钮
  expect(app.viewStyle("id:clear-log-wrap")?.opacity).toBe(0);
  await app.type("id:command-input", "AT");
  expect(app.viewStyle("id:clear-log-wrap")?.opacity).toBe(1);

  // 下拉选框支持 Escape 关闭
  await app.press("id:baud-select");
  await app.waitFor("text:2400");
  await app.keyboard.press("Escape");
  await app.wait(200);
  expect(app.shows("text:2400")).toBe(false);

  // 从紧邻下方的 SPP 名称输入框 Shift+Tab 回到校验位分段组，方向键切换选项
  await app.type("id:input-spp-name", "");
  await app.keyboard.press("Shift+Tab");
  await app.keyboard.press("ArrowRight");
  expect(app.accessibility("id:parity-odd")?.checked).toBe("true");
  expect(app.enabled("id:apply-config")).toBe(true);
  await app.keyboard.press("ArrowLeft");
  expect(app.accessibility("id:parity-none")?.checked).toBe("true");
  expect(app.enabled("id:apply-config")).toBe(false);
});
