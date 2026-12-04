/**
 * [INPUT]: 终端会话、参数表单控制器、NSH 翻译字典与 ui 控件层。
 * [OUTPUT]: BT578 参数配置面板（探测、读取、实体串口门控、校验位、名称、PIN、只读信息、应用与重启确认）。
 * [POS]: 主工作区左侧（窄窗口时位于上方）的参数配置视图。承担重启确认弹窗、读屏关联与失败项滚动定位。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { computed, effect, reduceMotion, Scroll, Text, View, type ViewRef } from "nsh";
import { t } from "nsh/i18n";
import { BT578_COMMANDS, type BaudCode, type ParityCode } from "./protocol/bt578.commands";
import { BAUD_CODES, PARITY_CODES, type ConfigForm, type FieldOutcome } from "./config-form";
import { UART_FRAME, type ConfigField, type TerminalSession } from "./terminal-session";
import { Button, SegmentedControl, TextField } from "./ui/controls";
import { Feedback } from "./ui/console";
import { confirmAction } from "./ui/dialog";
import { FieldRow, ReadonlyRow, type FieldNote } from "./ui/form";
import { SelectField } from "./ui/select";

const PARITY_KEYS = { 0: "none", 1: "odd", 2: "even" } as const;

function noteForOutcome(outcome: FieldOutcome | null): FieldNote | null {
  if (!outcome) return null;
  switch (outcome.kind) {
    case "validation":
      return { text: t(`validation.${outcome.error}`), tone: "error" };
    case "applied":
      return { text: t("configStatus.applied"), tone: "applied" };
    case "appliedReadbackFailed":
      return { text: t("fieldErrors.appliedReadbackFailed"), tone: "error" };
    case "unchanged":
      return { text: t("configStatus.unchanged"), tone: "muted" };
    case "notApplied":
      return { text: t("configStatus.notApplied"), tone: "muted" };
    case "reconnectFailed":
      return { text: t("fieldErrors.reconnectFailed"), tone: "error" };
    case "errorReconnectFailed":
      return { text: t("fieldErrors.errorReconnectFailed"), tone: "error" };
    case "error":
      return { text: t(`fieldErrors.${outcome.error}`), tone: "error" };
  }
}

export function ConfigPanel(props: {
  session: TerminalSession;
  form: ConfigForm;
  scrollable?: boolean;
  onTest?: () => void;
}) {
  const rowRefs: Partial<Record<ConfigField, ViewRef>> = {};

  // 应用部分失败后，将首个失败字段及其提示滚入可见区。
  effect(() => {
    const target = props.form.failedScrollTarget();
    if (!target) return;
    requestAnimationFrame(() => {
      rowRefs[target]?.reveal({ vertical: "nearest", animated: !reduceMotion() });
    });
  });

  const baudItems = BAUD_CODES.map((code) => ({
    value: String(code),
    title: String(BT578_COMMANDS.BAUD.rates[code]),
  }));

  const parityOptions = computed(() => PARITY_CODES.map((code) => ({
    value: String(code),
    label: t(`parityOptions.${PARITY_KEYS[code]}`),
    testID: `parity-${PARITY_KEYS[code]}`,
  })));

  const note = (field: ConfigField) => noteForOutcome(props.form.fieldOutcome(field));

  const addressView = computed<{ value: string | null; note: FieldNote | null }>(() => {
    const state = props.form.addressState();
    switch (state.kind) {
      case "ok":
        return { value: state.value, note: null };
      case "handshake":
        return { value: state.value, note: { text: t("addressFromHandshake"), tone: "muted" } };
      case "readFailed": {
        const reason = t(`fieldErrors.${state.error}`);
        return {
          value: state.cached,
          note: {
            text: state.cached ? t("addressReadFailedCached", { reason }) : reason,
            tone: "error",
          },
        };
      }
      case "empty":
        return { value: null, note: null };
    }
  });

  async function requestRestart() {
    if (!props.form.canOperate()) return;
    const confirmed = await confirmAction({
      title: t("restartConfirmTitle"),
      description: t("restartConfirmBody"),
      confirmLabel: t("restartConfirmAction"),
      cancelLabel: t("cancel"),
      destructive: true,
    });
    if (confirmed) await props.form.reset();
  }

  function renderFields() {
    return (
      <View class="gap-3">
        <FieldRow
          label={t("fields.baud")}
          hint={props.form.uartLocked() ? t("fields.uartUseBle") : undefined}
          note={note("baud")}
          noteTestID="status-baud"
          rowRef={(node) => { rowRefs.baud = node; }}
        >
          {(describedBy) => (
            <SelectField
              items={baudItems}
              value={props.form.draft().baud === null ? null : String(props.form.draft().baud)}
              label={t("fields.baud")}
              placeholder={t("valueEmpty")}
              disabled={!props.form.canEditField("baud")}
              invalid={note("baud")?.tone === "error"}
              mono
              accessibilityDescribedBy={describedBy()}
              onChange={(value) => { if (value !== null) props.form.setBaud(Number(value) as BaudCode); }}
              testID="baud-select"
            />
          )}
        </FieldRow>

        <FieldRow
          label={t("fields.parity")}
          hint={props.form.uartLocked() ? t("fields.uartUseBle") : t("fields.parityRestartNote")}
          note={note("parity")}
          noteTestID="status-parity"
          rowRef={(node) => { rowRefs.parity = node; }}
        >
          {(describedBy) => (
            <SegmentedControl
              options={parityOptions()}
              value={props.form.draft().parity === null ? null : String(props.form.draft().parity)}
              label={t("fields.parity")}
              disabled={!props.form.canEditField("parity")}
              accessibilityDescribedBy={describedBy()}
              onChange={(value) => props.form.setParity(Number(value) as ParityCode)}
              testID="parity-control"
            />
          )}
        </FieldRow>

        <FieldRow
          label={t("fields.sppName")}
          note={note("name")}
          noteTestID="status-name"
          rowRef={(node) => { rowRefs.name = node; }}
        >
          {(describedBy) => (
            <TextField
              label={t("fields.sppName")}
              placeholder={t("valueEmpty")}
              value={props.form.draft().name}
              disabled={!props.form.canEditField("name")}
              invalid={note("name")?.tone === "error"}
              mono
              accessibilityDescribedBy={describedBy()}
              onChange={props.form.setName}
              testID="input-spp-name"
            />
          )}
        </FieldRow>

        <FieldRow
          label={t("fields.bleName")}
          note={note("bleName")}
          noteTestID="status-bleName"
          rowRef={(node) => { rowRefs.bleName = node; }}
        >
          {(describedBy) => (
            <TextField
              label={t("fields.bleName")}
              placeholder={t("valueEmpty")}
              value={props.form.draft().bleName}
              disabled={!props.form.canEditField("bleName")}
              invalid={note("bleName")?.tone === "error"}
              mono
              accessibilityDescribedBy={describedBy()}
              onChange={props.form.setBleName}
              testID="input-ble-name"
            />
          )}
        </FieldRow>

        <FieldRow
          label={t("fields.pin")}
          note={note("pin")}
          noteTestID="status-pin"
          rowRef={(node) => { rowRefs.pin = node; }}
        >
          {(describedBy) => (
            <TextField
              label={t("fields.pin")}
              placeholder={t("valueEmpty")}
              value={props.form.draft().pin}
              disabled={!props.form.canEditField("pin")}
              invalid={note("pin")?.tone === "error"}
              mono
              accessibilityDescribedBy={describedBy()}
              onChange={props.form.setPin}
              testID="input-pin"
            />
          )}
        </FieldRow>

        <View class="gap-2 pt-1">
          <ReadonlyRow
            label={t("fields.frame")}
            value={t("fields.frameValue", { data: UART_FRAME.dataBits, stop: UART_FRAME.stopBits })}
            empty={t("valueEmpty")}
            mono
            testID="readonly-frame"
          />
          <ReadonlyRow
            label={t("fields.address")}
            value={addressView().value}
            empty={t("valueEmpty")}
            mono
            note={addressView().note}
            noteTestID="status-address"
            testID="readonly-address"
          />
        </View>
      </View>
    );
  }

  return (
    <View class={props.scrollable ? "min-h-0 flex-1 gap-4" : "gap-4"} testID="config-panel">
      <View class="flex-row items-center justify-between gap-2">
        <Text class="text-lg font-semibold text-foreground" role="header">{t("parametersTitle")}</Text>
        <View class="flex-row items-center gap-2">
          <Button
            label={t("test")}
            disabled={!props.form.canOperate()}
            onPress={() => {
              props.onTest?.();
              void props.session.test();
            }}
            testID="test-at"
          />
          <Button
            label={t(props.form.reading() ? "readingConfig" : "readConfig")}
            disabled={!props.form.canOperate()}
            busy={props.form.reading()}
            onPress={() => { void props.form.readAll(); }}
            testID="read-config"
          />
        </View>
      </View>

      <If when={props.form.restarting()}>
        <Feedback text={t("restartingParams")} tone="waiting" testID="restarting-notice" />
      </If>

      <If when={props.scrollable} else={renderFields()}>
        <Scroll class="min-h-0 flex-1" contentClass="pb-1">
          {renderFields()}
        </Scroll>
      </If>

      <View class="flex-row items-center justify-between gap-2 pt-1">
        <Button
          label={t("restartAdapter")}
          variant="outline"
          disabled={!props.form.canOperate()}
          onPress={() => { void requestRestart(); }}
          testID="restart-adapter"
        />
        <Button
          label={t(props.form.applying() ? "applyingConfig" : "applyConfig")}
          variant="primary"
          disabled={!props.form.canApply()}
          busy={props.form.applying()}
          onPress={() => { void props.form.apply(); }}
          testID="apply-config"
        />
      </View>
    </View>
  );
}
