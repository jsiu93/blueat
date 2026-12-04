/**
 * [INPUT]: 终端会话、语言偏好与 ui 控件。
 * [OUTPUT]: BlueAT 的连接与重启状态、收发日志和手动指令界面。
 * [POS]: 单窗口页面。状态和传输副作用归终端会话所有。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { computed, platform, signal, Text, View } from "nsh";
import { createLanguage } from "./locales/language";
import { createTerminalSession } from "./terminal-session";
import { Button, CommandInput } from "./ui/controls";
import { Feedback, LinkStatus, WireLog } from "./ui/console";
import { DeviceSelect } from "./ui/select";

export function Terminal() {
  const language = createLanguage();
  const copy = language.messages;
  const session = createTerminalSession();
  const draft = signal("");
  const choices = computed(() => session.devices().map((device) => ({
    value: device.id,
    group: copy().deviceGroup[device.kind],
    title: device.kind === "ble"
      ? copy().bleOption(device.name, device.rssi)
      : copy().portOption(device.name, copy().portKind[device.bt578 ? "bt578" : device.portKind ?? "unknown"]),
  })));
  const restarting = () => session.link() === "restarting";
  const pendingLink = () => session.link() === "opening" || session.link() === "closing" || restarting();
  const connected = () => session.link() === "connected";
  const transportOpen = () => session.link() === "handshaking" || connected();
  const ready = () => connected() && !session.waiting();
  const placeholder = () => {
    if (!session.scanning() && choices().length === 0) return copy().noDevices;
    return platform.os === "windows" && session.devices().every((device) => device.kind === "serial")
      ? copy().chooseOutgoing : copy().chooseDevice;
  };
  const feedback = () => {
    if (language.saveFailed()) return copy().languageSaveFailed;
    const notice = session.notice();
    const issue = session.scanIssue();
    switch (notice) {
      case "scanFailed":
        return issue ? copy().scanIssue[issue] : copy().scanFailed;
      case "openFailed":
      case "handshakeTimeout":
      case "linkLost":
      case "reconnectFailed":
        return copy()[notice];
      case null:
        if (restarting()) return "";
        return session.waiting() ? copy().waiting
          : session.reply() ?? (issue && session.link() === "idle" ? copy().scanIssue[issue] : "");
      default:
        return copy().errors[notice];
    }
  };

  return (
    <View class="flex-1 bg-background px-6 pb-4 pt-4">
      <View class="flex-row items-center gap-2">
        <DeviceSelect
          items={choices()}
          value={session.selected()}
          displayValue={session.selectedDevice()?.name}
          label={copy().deviceLabel}
          placeholder={placeholder()}
          disabled={session.link() !== "idle" || choices().length === 0}
          onChange={session.selectDevice}
          testID="device-select"
        />
        <Button
          label={session.scanning() ? copy().scanning : copy().refresh}
          disabled={session.scanning() || restarting()}
          busy={session.scanning()}
          onPress={session.refresh}
          testID="refresh-devices"
        />
        <Button
          label={transportOpen() || session.link() === "closing" || restarting() ? copy().disconnect : copy().connect}
          variant={session.link() === "idle" ? "primary" : "outline"}
          disabled={pendingLink() || session.selected() === null || (session.link() === "idle" && session.waiting())}
          busy={pendingLink()}
          onPress={() => transportOpen() ? session.disconnect() : session.connect()}
          testID="connect-device"
        />
        <LinkStatus
          label={copy().link[session.link()]}
          address={connected() ? session.address() : null}
          addressLabel={copy().addressLabel}
          tone={connected() ? "connected" : session.link() === "idle" ? "idle" : "working"}
        />
        <Button
          label={copy().nextLanguage}
          accessibilityLabel={copy().switchLanguage}
          variant="ghost"
          onPress={language.toggle}
          testID="switch-language"
        />
      </View>

      <View class="min-h-0 flex-1 gap-3 pt-6">
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-lg font-semibold text-foreground" role="header">{copy().logTitle}</Text>
          <Button label={copy().test} onPress={session.test} disabled={!ready()} testID="test-at" />
        </View>
        <WireLog entries={session.entries()} empty={copy().logEmpty} label={copy().logTitle} />
        <View class="flex-row items-center gap-2">
          <Text class="shrink-0 text-sm font-medium text-foreground">{copy().commandLabel}</Text>
          <CommandInput
            label={copy().commandLabel}
            placeholder={copy().commandHint}
            value={draft()}
            invalid={session.notice() === "invalidCommand" || session.notice() === "invalidParameter"}
            onChange={draft.set}
            onSubmit={(value) => { if (value.trim()) void session.send(value); }}
            testID="command-input"
          />
          <Button
            label={copy().send}
            variant={connected() ? "primary" : "outline"}
            disabled={!ready() || !draft().trim()}
            busy={session.waiting()}
            onPress={() => session.send(draft())}
            testID="send-command"
          />
        </View>
        <If when={feedback()}>
          <Feedback
            text={feedback()}
            tone={language.saveFailed() || session.notice() || (session.scanIssue() && session.link() === "idle")
              ? "error" : session.waiting() ? "waiting" : "reply"}
          />
        </If>
      </View>
    </View>
  );
}
