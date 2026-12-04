/**
 * [INPUT]: 终端会话、参数配置面板、NSH 窗口尺寸与翻译词条、语言偏好和 ui 控件。
 * [OUTPUT]: BlueAT 顶部连接栏、响应式参数配置与收发日志双栏工作区。
 * [POS]: 单窗口根页面。状态归会话与参数表单，页面负责双栏编排与按意图显示的日志清理。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { computed, platform, Scroll, signal, Text, View, windowSize } from "nsh";
import { t } from "nsh/i18n";
import { ConfigPanel } from "./ConfigPanel";
import { createConfigForm } from "./config-form";
import { createLanguage } from "./locales/language";
import { createTerminalSession, type TerminalSession } from "./terminal-session";
import { Button, CommandInput } from "./ui/controls";
import { Feedback, IntentReveal, LinkStatus, WireLog } from "./ui/console";
import { DeviceSelect } from "./ui/select";

const SPLIT_MIN_WIDTH = 700;

export function TerminalWorkspace(props: { session: TerminalSession }) {
  const language = createLanguage();
  const form = createConfigForm(props.session);
  const draft = signal("");
  const clearedBeforeId = signal(-1);
  const logHovered = signal(false);
  const logFocused = signal(false);

  const wide = () => windowSize().width >= SPLIT_MIN_WIDTH;

  const choices = computed(() => props.session.devices().map((device) => {
    let title = device.name;
    if (device.kind === "serial") {
      const port = device.bt578 ? "bt578" : device.portKind ?? "unknown";
      title = t("portOption", { path: device.name, kind: t(`portKind.${port}`) });
    } else if (device.rssi != null) {
      title = t("bleOption", { name: device.name, rssi: device.rssi });
    }
    return { value: device.id, group: t(`deviceGroup.${device.kind}`), title };
  }));

  const visibleEntries = computed(() =>
    props.session.entries().filter((entry) => entry.id > clearedBeforeId()),
  );

  const restarting = () => props.session.link() === "restarting";
  const pendingLink = () => props.session.link() === "opening" || props.session.link() === "closing" || restarting();
  const connected = () => props.session.link() === "connected";
  const transportOpen = () => props.session.link() === "handshaking" || connected();
  const ready = () => connected() && !props.session.waiting();
  const clearVisible = () => visibleEntries().length > 0 && (logHovered() || logFocused());

  const placeholder = () => {
    if (!props.session.scanning() && choices().length === 0) return t("noDevices");
    return platform.os === "windows" && props.session.devices().every((device) => device.kind === "serial")
      ? t("chooseOutgoing") : t("chooseDevice");
  };

  const feedback = () => {
    if (language.saveFailed()) return t("languageSaveFailed");
    const notice = props.session.notice();
    const issue = props.session.scanIssue();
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
        return props.session.waiting() ? t("waiting")
          : props.session.reply() ?? (issue && props.session.link() === "idle" ? t(`scanIssue.${issue}`) : "");
      default:
        return t(`errors.${notice}`);
    }
  };

  function clearLog() {
    const entries = props.session.entries();
    const last = entries[entries.length - 1];
    if (last) clearedBeforeId.set(last.id);
  }

  function logSection(stacked: boolean) {
    return (
      <View
        class={stacked ? "h-56 gap-3" : "min-h-0 min-w-0 flex-1 gap-3"}
        testID="log-section"
        onMouseEnter={() => logHovered.set(true)}
        onMouseLeave={() => logHovered.set(false)}
        onFocusIn={() => logFocused.set(true)}
        onFocusOut={() => logFocused.set(false)}
      >
        <View class="min-h-9 flex-row items-center justify-between gap-2">
          <Text class="text-lg font-semibold text-foreground" role="header">{t("logTitle")}</Text>
          <If when={visibleEntries().length > 0}>
            <IntentReveal visible={clearVisible()} testID="clear-log-wrap">
              <Button
                label={t("clearLog")}
                variant="ghost"
                onPress={clearLog}
                testID="clear-log"
              />
            </IntentReveal>
          </If>
        </View>
        <WireLog entries={visibleEntries()} empty={t("logEmpty")} label={t("logTitle")} testID="wire-log" />
        <View class="flex-row items-center gap-2">
          <CommandInput
            label={t("commandLabel")}
            placeholder={t("commandHint")}
            value={draft()}
            invalid={props.session.notice() === "invalidCommand" || props.session.notice() === "invalidParameter"}
            onChange={draft.set}
            onSubmit={(value) => { if (value.trim()) void props.session.send(value); }}
            testID="command-input"
          />
          <Button
            label={t("send")}
            variant={connected() ? "primary" : "outline"}
            disabled={!ready() || !draft().trim()}
            busy={props.session.waiting()}
            onPress={() => { void props.session.send(draft()); }}
            testID="send-command"
          />
        </View>
        <If when={feedback()}>
          <Feedback
            text={feedback()}
            tone={language.saveFailed() || props.session.notice() || (props.session.scanIssue() && props.session.link() === "idle")
              ? "error" : props.session.waiting() ? "waiting" : "reply"}
            testID="terminal-feedback"
          />
        </If>
      </View>
    );
  }

  return (
    <View class="flex-1 bg-background px-6 pb-4 pt-4">
      <View class="shrink-0 flex-row items-center gap-2">
        <DeviceSelect
          items={choices()}
          value={props.session.selected()}
          displayValue={props.session.selectedDevice()?.name}
          label={t("deviceLabel")}
          placeholder={placeholder()}
          disabled={props.session.link() !== "idle" || choices().length === 0}
          onChange={props.session.selectDevice}
          testID="device-select"
        />
        <Button
          label={t(props.session.scanning() ? "scanning" : "refresh")}
          disabled={props.session.scanning() || restarting()}
          busy={props.session.scanning()}
          onPress={props.session.refresh}
          testID="refresh-devices"
        />
        <Button
          label={t(transportOpen() || props.session.link() === "closing" || restarting() ? "disconnect" : "connect")}
          variant={props.session.link() === "idle" ? "primary" : "outline"}
          disabled={pendingLink() || props.session.selected() === null || (props.session.link() === "idle" && props.session.waiting())}
          busy={pendingLink()}
          onPress={() => transportOpen() ? props.session.disconnect() : props.session.connect()}
          testID="connect-device"
        />
        <LinkStatus
          label={t(`link.${props.session.link()}`)}
          address={connected() ? props.session.address() : null}
          addressLabel={t("addressLabel")}
          tone={connected() ? "connected" : props.session.link() === "idle" ? "idle" : "working"}
        />
        <Button
          label={t("nextLanguage")}
          accessibilityLabel={t("switchLanguage")}
          variant="ghost"
          onPress={language.toggle}
          testID="switch-language"
        />
      </View>

      <If
        when={wide()}
        else={
          <Scroll class="mt-4 min-h-0 flex-1" contentClass="gap-6 pt-2 pb-2" testID="workspace-stacked">
            <ConfigPanel session={props.session} form={form} />
            {logSection(true)}
          </Scroll>
        }
      >
        <View class="min-h-0 flex-1 flex-row gap-6 pt-6" testID="workspace-split">
          <View class="min-h-0 w-88 shrink-0">
            <ConfigPanel session={props.session} form={form} scrollable />
          </View>
          {logSection(false)}
        </View>
      </If>
    </View>
  );
}

export function Terminal() {
  const session = createTerminalSession();
  return <TerminalWorkspace session={session} />;
}
