/**
 * [INPUT]: 界面测试宿主 config-ui.test-app.tsx、NSH 测试驱动、手动时钟与多传输设备样本。
 * [OUTPUT]: Phase 2B 全部交互与审查修复项（P1-1..3、P2-1..12）的端到端回归测试。
 * [POS]: Phase 2B 界面回归套件。驱动真实 TerminalWorkspace 与 ConfigPanel。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { expect, open, test } from "nsh/test";
import { RESPONSE_TIMEOUT_MS } from "./protocol/bt578";
import { RECONNECT_BACKOFF_MS } from "./terminal-session";

type SampleDevice = {
  id: string;
  name: string;
  kind: "ble" | "serial";
  bt578: boolean;
  rssi?: number;
  portKind?: "bluetooth" | "usb" | "pci" | "unknown";
};

const bleA: SampleDevice = { id: "ble:dev-a", name: "BT578_BLE_A", kind: "ble", bt578: true, rssi: -55 };
const bleB: SampleDevice = { id: "ble:dev-b", name: "BT578_BLE_B", kind: "ble", bt578: true, rssi: -62 };
const usbSerial: SampleDevice = {
  id: "serial:/dev/cu.usbserial-1",
  name: "/dev/cu.usbserial-1",
  kind: "serial",
  portKind: "usb",
  bt578: false,
};

async function openFixture(options?: {
  devices?: SampleDevice[];
  afterScan?: (attempt: number) => SampleDevice[];
  width?: number;
  height?: number;
}) {
  let scans = 0;
  const initial = options?.devices ?? [bleA];
  const app = await open("./config-ui.test-app.tsx", {
    platform: "macos",
    locale: "en-US",
    width: options?.width ?? 780,
    height: options?.height ?? 510,
    clock: {},
    host: {},
    modules: {
      "blueat-native": {
        "Transport.listDevices": async () => ({
          devices: scans++ === 0 ? initial : (options?.afterScan ? options.afterScan(scans - 1) : initial),
          serialUnavailable: false,
        }),
      },
    },
  });
  await app.waitUntil(() => app.enabled("id:connect-device"));
  return app;
}

test("enforces diff-only apply, baud dropdown, instant validation, and a11y descriptions", async () => {
  const app = await openFixture();

  expect(app.enabled("id:read-config")).toBe(false);
  expect(app.enabled("id:apply-config")).toBe(false);
  expect(app.enabled("id:restart-adapter")).toBe(false);
  // P2-10: 无重复标签
  expect(app.texts()).toContain("Data / Stop");
  expect(app.texts()).toContain("8 / 1");
  expect(app.texts()).not.toContain("Data 8 · Stop 1");

  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  // P2-4: 连接后首次读取前标明握手获取的地址来源
  expect(app.shows("id:status-address >> text:From connect")).toBe(true);

  await app.press("id:read-config");
  await app.waitFor("text:115200");
  expect(app.shows("id:status-address")).toBe(false);
  expect(app.value("id:input-spp-name")).toBe("BT578_SPP_DEMO");
  expect(app.value("id:input-ble-name")).toBe("BT578_BLE_DEMO");
  expect(app.value("id:input-pin")).toBe("0000");
  expect(app.enabled("id:apply-config")).toBe(false);

  // P2-6: 校验位组关联重启提示读屏描述
  expect(app.accessibility("id:parity-none")?.description).toBe("Restarts adapter");

  // 非法输入即时校验 + P2-6 读屏描述关联错误节点
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "bad name");
  await app.waitFor("id:status-name >> text:Use letters, digits, -, / or _.");
  expect(app.accessibility("id:input-spp-name")?.description).toBe("Use letters, digits, -, / or _.");
  expect(app.enabled("id:apply-config")).toBe(false);

  await app.clear("id:input-ble-name");
  await app.type("id:input-ble-name", "1234567890123456789");
  await app.waitFor("id:status-bleName >> text:Use at most 18 characters.");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "12");
  await app.waitFor("id:status-pin >> text:Enter 4 letters or digits.");
  expect(app.enabled("id:apply-config")).toBe(false);

  // 恢复原值并验证波特率下拉触发差异启用
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "BT578_SPP_DEMO");
  await app.clear("id:input-ble-name");
  await app.type("id:input-ble-name", "BT578_BLE_DEMO");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "0000");
  expect(app.enabled("id:apply-config")).toBe(false);

  await app.press("id:baud-select");
  await app.waitFor("text:57600");
  await app.press("text:57600");
  await app.waitUntil(() => app.enabled("id:apply-config"));

  await app.press("id:baud-select");
  await app.press("text:115200");
  await app.waitUntil(() => !app.enabled("id:apply-config"));
});

test("P1-1: gates baud and parity on physical USB serial while allowing name and PIN edits", async () => {
  const app = await openFixture({ devices: [usbSerial] });
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  expect(app.accessibility("label:Baud rate")?.disabled).toBe(true);
  expect(app.enabled("id:parity-none")).toBe(false);
  expect(app.accessibility("label:Baud rate")?.description).toBe("Use BLE to change");
  expect(app.texts()).toContain("Use BLE to change");

  // 名称与 PIN 在实体串口下仍可编辑并应用
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "USB_SPP");
  expect(app.enabled("id:apply-config")).toBe(true);
  await app.press("id:apply-config");
  await app.waitFor("id:status-name >> text:Applied");
});

test("P2-5: shows concise per-field outcomes inside field status scopes without global duplication", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.host.send("scenario", { rejectPin: true });
  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "BlueAT/Lab");
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "00a1");
  await app.press("id:baud-select");
  await app.press("text:57600");

  await app.press("id:apply-config");
  await app.waitFor("id:status-name >> text:Applied");
  expect(app.shows("id:status-pin >> text:Rejected by adapter.")).toBe(true);
  expect(app.shows("id:status-baud >> text:Not applied")).toBe(true);
  // 全局反馈区不重复显示字段拒绝错误
  expect(app.shows("id:terminal-feedback")).toBe(false);
  expect(app.value("id:input-pin")).toBe("00a1");
});

test("P1-2 & P1-3: PIN timeout blocks re-apply of parity, and same-device re-read preserves edits", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.host.send("scenario", { timeoutPin: true });
  await app.clear("id:input-pin");
  await app.type("id:input-pin", "00a1");
  await app.press("id:parity-even");
  await app.press("id:apply-config");

  await app.wait(RESPONSE_TIMEOUT_MS);
  await app.waitFor("id:status-pin >> text:Timed out. Read again.");
  expect(app.shows("id:status-parity >> text:Not applied")).toBe(true);
  // P1-2: PIN 超时后不能跳过 PIN 去执行校验位重启
  expect(app.enabled("id:apply-config")).toBe(false);
  expect(app.texts().some((t) => t.includes("AT+UARTMODE0,2"))).toBe(false);
  expect(app.value("id:input-pin")).toBe("00a1");

  // P1-3: 同一设备重读更新未编辑项（波特率 38400），保留待提交的 PIN 与校验位草稿
  await app.host.send("scenario", { setDeviceBaud: "6" });
  await app.press("id:read-config");
  await app.waitFor("text:38400");
  expect(app.value("id:input-pin")).toBe("00a1");
  expect(app.accessibility("id:parity-even")?.checked).toBe("true");
  expect(app.enabled("id:apply-config")).toBe(true);
});

test("P1-3: manual restart preserves unsubmitted draft edits after reconnecting to same device", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.clear("id:input-spp-name");
  await app.type("id:input-spp-name", "Unsaved_SPP");
  await app.host.send("scenario", { setDeviceBaud: "6" });

  app.onDialog(() => "Restart");
  await app.press("id:restart-adapter");
  await app.waitFor("id:restarting-notice");
  await app.wait(RECONNECT_BACKOFF_MS[0]);
  await app.waitFor("text:Connected");
  await app.waitFor("text:38400");
  expect(app.value("id:input-spp-name")).toBe("Unsaved_SPP");
  expect(app.enabled("id:apply-config")).toBe(true);
});

test("P2-1: distinguishes write timeout + reconnectFailed and write ok + readback timeout", async () => {
  // 场景 A：校验位写入确认 + 复连成功，但校验位回读超时
  const appA = await openFixture();
  await appA.press("id:connect-device");
  await appA.waitFor("text:Connected");
  await appA.press("id:read-config");
  await appA.waitFor("text:115200");

  await appA.host.send("scenario", { failParityReadback: true });
  await appA.press("id:parity-even");
  await appA.press("id:apply-config");
  await appA.waitFor("id:restarting-notice");
  await appA.wait(RECONNECT_BACKOFF_MS[0]);
  await appA.wait(RESPONSE_TIMEOUT_MS);
  await appA.waitFor("text:Connected");
  await appA.waitFor("id:status-parity >> text:Applied; readback failed.");

  // 场景 B：校验位写入超时 + 复连失败
  const appB = await openFixture({ afterScan: () => [] });
  await appB.press("id:connect-device");
  await appB.waitFor("text:Connected");
  await appB.press("id:read-config");
  await appB.waitFor("text:115200");

  await appB.host.send("scenario", { timeoutParityWrite: true });
  await appB.press("id:parity-even");
  await appB.press("id:apply-config");
  await appB.waitFor("id:restarting-notice");
  await appB.wait(RESPONSE_TIMEOUT_MS);
  for (const delay of RECONNECT_BACKOFF_MS) await appB.wait(delay);
  await appB.waitFor("id:status-parity >> text:Write failed; reconnect failed.");
});

test("P2-2: switching from failed device A to device B clears stale field results", async () => {
  const app = await openFixture({
    devices: [bleA, bleB],
    afterScan: () => [bleB],
  });
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.press("id:parity-even");
  await app.press("id:apply-config");
  await app.waitFor("id:restarting-notice");
  for (const delay of RECONNECT_BACKOFF_MS) await app.wait(delay);
  await app.waitFor("text:Disconnected");

  // 选择并连接设备 B，在首次读取前不显示 A 的任何字段结果
  await app.press("id:device-select");
  await app.waitFor("text:BT578_BLE_B  ·  -62 dBm");
  await app.press("text:BT578_BLE_B  ·  -62 dBm");
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  expect(app.shows("id:status-parity")).toBe(false);
  expect(app.shows("id:status-name")).toBe(false);
});

test("P2-3: async disconnect while baud dropdown is open closes popup and blocks edit", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  await app.press("id:baud-select");
  await app.waitFor("text:2400");
  await app.host.send("scenario", { emitDisconnect: true });
  await app.waitFor("text:Disconnected");
  await app.wait(200);
  expect(app.shows("text:2400")).toBe(false);
  expect(app.accessibility("label:Baud rate")?.disabled).toBe(true);
});

test("P2-4: address row surfaces read failure alongside cached handshake address", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.host.send("scenario", { failAddressRead: true });

  await app.press("id:read-config");
  await app.wait(RESPONSE_TIMEOUT_MS);
  await app.waitFor("id:status-address");
  expect(app.shows("id:status-address >> text:Timed out. Read again. Showing address from connect.")).toBe(true);
});

test("P2-12: restart confirmation uses neutral copy and cancels safely", async () => {
  const app = await openFixture({ afterScan: () => [] });
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");

  app.onDialog(() => "Cancel");
  await app.press("id:restart-adapter");
  expect(app.dialogs()[0].title).toBe("Restart adapter?");
  expect(app.dialogs()[0].message).toBe("The connection will drop and BlueAT will try to reconnect.");
  expect(app.shows("id:restarting-notice")).toBe(false);
});

test("P2-7 & P2-9: keyboard clear keeps focus in log input, and resize preserves history scroll", async () => {
  const app = await openFixture();
  await app.press("id:connect-device");
  await app.waitFor("text:Connected");
  await app.press("id:read-config");
  await app.waitFor("text:115200");

  // 键盘 Shift+Tab 进入校验位组并左右切换
  await app.type("id:input-spp-name", "");
  await app.keyboard.press("Shift+Tab");
  await app.keyboard.press("ArrowRight");
  expect(app.accessibility("id:parity-odd")?.checked).toBe("true");
  await app.keyboard.press("ArrowLeft");
  expect(app.accessibility("id:parity-none")?.checked).toBe("true");

  // P2-7: 聚焦日志输入框显现清空按钮 -> Shift+Tab 到清空按钮 -> Space 激活清空 -> 焦点移至指令输入框
  await app.type("id:command-input", "");
  await app.waitUntil(() => app.viewStyle("id:clear-log-wrap")?.opacity === 1);
  await app.keyboard.press("Shift+Tab");
  await app.keyboard.press("Space");
  await app.waitFor("text:No traffic yet");
  expect(app.shows("id:clear-log")).toBe(false);
  // 清空后直接向当前焦点键入字符应进入 command-input，再按 Tab 移至发送按钮并用 Space 提交
  await app.keyboard.press("a");
  await app.keyboard.press("t");
  expect(app.value("id:command-input")).toBe("at");
  await app.keyboard.press("Tab");
  await app.keyboard.press("Space");
  await app.waitFor("text:+OK\\r\\n");

  // P2-9: 注入长日志，向上滚动浏览历史后跨越 700 pt 断点，保留历史锚点
  await app.host.send("scenario", { seedLog: 28 });
  await app.waitFor("text:+LOG=28\\r\\n");
  await app.scroll("id:wire-log", -480);
  await app.wait(100);
  const beforeResizeTexts = app.texts().filter((entry) => entry.startsWith("+LOG="));
  expect(beforeResizeTexts.some((entry) => entry === "+LOG=28\\r\\n")).toBe(false);

  await app.setViewport(600, 360);
  await app.waitFor("id:workspace-stacked");
  await app.setViewport(780, 510);
  await app.waitFor("id:workspace-split");
  await app.wait(100);
  const afterResizeTexts = app.texts().filter((entry) => entry.startsWith("+LOG="));
  expect(afterResizeTexts.some((entry) => entry === "+LOG=28\\r\\n")).toBe(false);
});
