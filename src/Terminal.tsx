/**
 * [INPUT]: 终端会话、NSH 本地化词条、语言偏好与 ui 控件。
 * [OUTPUT]: BlueAT 的连接与重启状态、收发日志和手动指令界面。
 * [POS]: 单窗口页面。状态和传输副作用归终端会话所有。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { computed, platform, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { createLanguage } from "./locales/language";
import { createTerminalSession } from "./terminal-session";
import { Button, CommandInput } from "./ui/controls";
import { Feedback, LinkStatus, WireLog } from "./ui/console";
import { DeviceSelect } from "./ui/select";

export function Terminal() {
  const language = createLanguage();
  const session = createTerminalSession();
  const draft = signal("");
  const choices = computed(() => session.devices().map((device) => {
    let title = device.name;
    if (device.kind === "serial") {
      const port = device.bt578 ? "bt578" : device.portKind ?? "unknown";
      title = t("portOption", { path: device.name, kind: t(`portKind.${port}`) });
    } else if (device.rssi != null) {
      title = t("bleOption", { name: device.name, rssi: device.rssi });
    }
    return { value: device.id, group: t(`deviceGroup.${device.kind}`), title };
  }));
  const restarting = () => session.link() === "restarting";
  const pendingLink = () => session.link() === "opening" || session.link() === "closing" || restarting();
  const connected = () => session.link() === "connected";
  const transportOpen = () => session.link() === "handshaking" || connected();
  const ready = () => connected() && !session.waiting();
  const placeholder = () => {
    if (!session.scanning() && choices().length === 0) return t("noDevices");
    return platform.os === "windows" && session.devices().every((device) => device.kind === "serial")
      ? t("chooseOutgoing") : t("chooseDevice");
  };
  const feedback = () => {
    if (language.saveFailed()) return t("languageSaveFailed");
    const notice = session.notice();
    const issue = session.scanIssue();
    switch (notice) {
      case "scanFailed":
        return issue ? t(`scanIssue.${issue}`) : t("scanFailed");
      case "openFailed":
      case "handshakeTimeout":
      case "linkLost":
      case "reconnectFailed":
        return t(notice);
      case null:
        if (restarting()) return "";
        return session.waiting() ? t("waiting")
          : session.reply() ?? (issue && session.link() === "idle" ? t(`scanIssue.${issue}`) : "");
      default:
        return t(`errors.${notice}`);
    }
  };

  return (
    <View class="flex-1 bg-background px-6 pb-4 pt-4">
      <View class="flex-row items-center gap-2">
        <DeviceSelect
          items={choices()}
          value={session.selected()}
          displayValue={session.selectedDevice()?.name}
          label={t("deviceLabel")}
          placeholder={placeholder()}
          disabled={session.link() !== "idle" || choices().length === 0}
          onChange={session.selectDevice}
          testID="device-select"
        />
        <Button
          label={t(session.scanning() ? "scanning" : "refresh")}
          disabled={session.scanning() || restarting()}
          busy={session.scanning()}
          onPress={session.refresh}
          testID="refresh-devices"
        />
        <Button
          label={t(transportOpen() || session.link() === "closing" || restarting() ? "disconnect" : "connect")}
          variant={session.link() === "idle" ? "primary" : "outline"}
          disabled={pendingLink() || session.selected() === null || (session.link() === "idle" && session.waiting())}
          busy={pendingLink()}
          onPress={() => transportOpen() ? session.disconnect() : session.connect()}
          testID="connect-device"
        />
        <LinkStatus
          label={t(`link.${session.link()}`)}
          address={connected() ? session.address() : null}
          addressLabel={t("addressLabel")}
          tone={connected() ? "connected" : session.link() === "idle" ? "idle" : "working"}
        />
        <Button
          label={t("nextLanguage")}
          accessibilityLabel={t("switchLanguage")}
          variant="ghost"
          onPress={language.toggle}
          testID="switch-language"
        />
      </View>

      <View class="min-h-0 flex-1 gap-3 pt-6">
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-lg font-semibold text-foreground" role="header">{t("logTitle")}</Text>
          <Button label={t("test")} onPress={session.test} disabled={!ready()} testID="test-at" />
        </View>
        <WireLog entries={session.entries()} empty={t("logEmpty")} label={t("logTitle")} />
        <View class="flex-row items-center gap-2">
          <Text class="shrink-0 text-sm font-medium text-foreground">{t("commandLabel")}</Text>
          <CommandInput
            label={t("commandLabel")}
            placeholder={t("commandHint")}
            value={draft()}
            invalid={session.notice() === "invalidCommand" || session.notice() === "invalidParameter"}
            onChange={draft.set}
            onSubmit={(value) => { if (value.trim()) void session.send(value); }}
            testID="command-input"
          />
          <Button
            label={t("send")}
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
