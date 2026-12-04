/**
 * [INPUT]: NSH Base 的 Select、Reicon 箭头、应用主题和共享控件几何。
 * [OUTPUT]: 统一弹层表面的桌面选框（SelectField）和设备分组选框（DeviceSelect）。
 * [POS]: ui 的选框体系。禁用时自动收起已展开弹层并阻断选项写入。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { effect, Image, reduceMotion, signal, Text, token, View, type ViewRef } from "nsh";
import { Select, type SelectItem } from "nsh/base";
import chevron from "../../assets/chevron-down.svg";
import { controlFrame, focusRing } from "./controls";
import { motion, transition } from "./motion";

type SelectFieldProps = {
  items: SelectItem[];
  value: string | null;
  displayValue?: string;
  label: string;
  placeholder: string;
  disabled?: boolean;
  invalid?: boolean;
  mono?: boolean;
  middleEllipsis?: boolean;
  accessibilityDescribedBy?: ViewRef | null;
  onChange: (value: string | null) => void;
  testID?: string;
};

export function SelectField(props: SelectFieldProps) {
  const open = signal(false);

  // 断连或进入重启禁用时，立即收起已展开的弹层。
  effect(() => {
    if (props.disabled && open()) open.set(false);
  });

  const popupStart = () => reduceMotion() ? undefined : {
    opacity: 0,
    transform: [{ translateY: -motion.distance }, { scale: motion.popupScale }],
  };
  const effectiveItems = () => props.disabled
    ? props.items.map((item) => ({ ...item, disabled: true }))
    : props.items;
  const shownText = () => {
    if (props.displayValue !== undefined) return props.displayValue;
    if (props.value === null) return props.placeholder;
    return props.items.find((item) => item.value === props.value)?.title ?? props.placeholder;
  };
  const mono = () => props.mono !== false;

  return (
    <View class="min-w-0 flex-1">
      <Select
        items={effectiveItems()}
        value={props.value}
        open={props.disabled ? false : open()}
        disabled={props.disabled}
        placeholder={props.placeholder}
        accessibilityLabel={props.label}
        accessibilityDescribedBy={props.accessibilityDescribedBy}
        testID={props.testID}
        cover={false}
        onChange={({ value }) => { if (!props.disabled) props.onChange(value); }}
        onOpenChange={({ open: next }) => open.set(props.disabled ? false : next)}
        popupClass="rounded-(--radius-popover) border border-input bg-popover p-1"
        popupStyle={{ ...transition(motion.popupEnter), transformOrigin: "top left" }}
        popupStartingStyle={popupStart()}
        popupEndingStyle={{ ...popupStart(), ...transition(motion.popupExit) }}
        itemClass={`min-h-9 justify-center rounded-(--radius) px-3 py-1 text-sm text-popover-foreground hover:bg-accent focus:bg-accent selected:bg-accent-pressed active:bg-accent-pressed ${mono() ? "font-mono tabular-nums" : ""}`}
        groupClass="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground"
        trigger={
          <View
            class={`${controlFrame} ${focusRing} flex-row items-center gap-2 border bg-card py-1 hover:bg-accent active:bg-accent-pressed disabled:opacity-45`}
            classList={{
              "border-input": !props.invalid,
              "border-destructive": !!props.invalid,
              "bg-accent-pressed": open() && !props.disabled,
            }}
            accessibilityState={{ invalid: props.invalid }}
            style={transition()}
          >
            <Text
              class={`min-w-0 flex-1 line-clamp-1 text-sm ${
                props.value ? `${mono() ? "font-mono tabular-nums " : ""}text-foreground` : "text-muted-foreground"
              }`}
              style={props.value && props.middleEllipsis ? { textOverflow: "ellipsis-middle" } : undefined}
            >
              {shownText()}
            </Text>
            <View class="size-6 shrink-0 items-center justify-center" accessibilityElementsHidden>
              <Image src={chevron} style={{ tintColor: token("muted-foreground") }} />
            </View>
          </View>
        }
      />
    </View>
  );
}

type DeviceSelectProps = {
  items: SelectItem[];
  value: string | null;
  displayValue?: string;
  label: string;
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  testID?: string;
};

export function DeviceSelect(props: DeviceSelectProps) {
  return (
    <SelectField
      items={props.items}
      value={props.value}
      displayValue={props.displayValue}
      label={props.label}
      placeholder={props.placeholder}
      disabled={props.disabled}
      mono
      middleEllipsis
      onChange={props.onChange}
      testID={props.testID}
    />
  );
}
