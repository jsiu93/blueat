/**
 * [INPUT]: 终端会话、参数表单控制器、NSH 翻译字典与 ui 控件层。
 * [OUTPUT]: BT578 参数配置面板（探测、读取、波特率、校验位、名称、PIN、只读信息、应用与重启）。
 * [POS]: 主工作区左侧（窄窗口时位于上方）的参数配置视图。不直接调用 nsh/base。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { computed, Scroll, Text, View } from "nsh";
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
    case "unchanged":
      return { text: t("configStatus.unchanged"), tone: "muted" };
    case "notApplied":
      return { text: t("configStatus.notApplied"), tone: "muted" };
    case "reconnectFailed":
      return { text: t("reconnectFailed"), tone: "error" };
    case "error":
      return { text: t(`errors.${outcome.error}`), tone: "error" };
  }
}

export function ConfigPanel(props: { session: TerminalSession; form: ConfigForm; scrollable?: boolean }) {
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
        <FieldRow label={t("fields.baud")} note={note("baud")} noteTestID="status-baud">
          <SelectField
            items={baudItems}
            value={props.form.draft().baud === null ? null : String(props.form.draft().baud)}
            label={t("fields.baud")}
            placeholder={t("valueEmpty")}
            disabled={!props.form.canEditField("baud")}
            invalid={note("baud")?.tone === "error"}
            mono
            onChange={(value) => { if (value !== null) props.form.setBaud(Number(value) as BaudCode); }}
            testID="baud-select"
          />
        </FieldRow>

        <FieldRow
          label={t("fields.parity")}
          hint={t("fields.parityRestartNote")}
          note={note("parity")}
          noteTestID="status-parity"
        >
          <SegmentedControl
            options={parityOptions()}
            value={props.form.draft().parity === null ? null : String(props.form.draft().parity)}
            label={t("fields.parity")}
            disabled={!props.form.canEditField("parity")}
            onChange={(value) => props.form.setParity(Number(value) as ParityCode)}
            testID="parity-control"
          />
        </FieldRow>

        <FieldRow label={t("fields.sppName")} note={note("name")} noteTestID="status-name">
          <TextField
            label={t("fields.sppName")}
            placeholder={t("valueEmpty")}
            value={props.form.draft().name}
            disabled={!props.form.canEditField("name")}
            invalid={note("name")?.tone === "error"}
            mono
            onChange={props.form.setName}
            testID="input-spp-name"
          />
        </FieldRow>

        <FieldRow label={t("fields.bleName")} note={note("bleName")} noteTestID="status-bleName">
          <TextField
            label={t("fields.bleName")}
            placeholder={t("valueEmpty")}
            value={props.form.draft().bleName}
            disabled={!props.form.canEditField("bleName")}
            invalid={note("bleName")?.tone === "error"}
            mono
            onChange={props.form.setBleName}
            testID="input-ble-name"
          />
        </FieldRow>

        <FieldRow label={t("fields.pin")} note={note("pin")} noteTestID="status-pin">
          <TextField
            label={t("fields.pin")}
            placeholder={t("valueEmpty")}
            value={props.form.draft().pin}
            disabled={!props.form.canEditField("pin")}
            invalid={note("pin")?.tone === "error"}
            mono
            onChange={props.form.setPin}
            testID="input-pin"
          />
        </FieldRow>

        <View class="gap-2 pt-1">
          <ReadonlyRow
            label={t("fields.frame")}
            value={t("fields.frameValue", { data: UART_FRAME.dataBits, stop: UART_FRAME.stopBits })}
            empty={t("valueEmpty")}
            mono={false}
            testID="readonly-frame"
          />
          <ReadonlyRow
            label={t("fields.address")}
            value={props.form.address()}
            empty={t("valueEmpty")}
            mono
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
            onPress={() => { void props.session.test(); }}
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
