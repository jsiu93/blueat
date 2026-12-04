/**
 * [INPUT]: NSH Base 的 Button、Input、RadioGroup 与 Radio，主题词元及共享动效。
 * [OUTPUT]: 桌面按钮、文本与指令输入框、同心圆角滑块分段控件及共享控件几何。
 * [POS]: ui 的核心控件层。业务表单和顶栏只通过此层使用基础控件。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { createAnimatedValue, effect, reduceMotion, signal, Text, token, View, type InputRef, type ViewRef } from "nsh";
import { Button as BaseButton, Input as BaseInput, Radio, RadioGroup } from "nsh/base";
import { motion, transition } from "./motion";

export const controlFrame = "min-h-9 rounded-(--radius) px-3";
export const focusRing = "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "ghost";
  disabled?: boolean;
  busy?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

const surface = {
  primary: "bg-primary hover:bg-primary-hover active:bg-primary-active",
  outline: "border border-input bg-card hover:bg-accent active:bg-accent-pressed",
  ghost: "hover:bg-accent active:bg-accent-pressed",
} as const;

export function Button(props: ButtonProps) {
  const variant = () => props.variant ?? "outline";
  return (
    <BaseButton
      class={`${controlFrame} ${focusRing} shrink-0 items-center justify-center py-1 disabled:opacity-45 ${surface[variant()]}`}
      style={transition()}
      activeStyle={reduceMotion() ? undefined : { transform: [{ scale: motion.pressScale }] }}
      disabled={props.disabled}
      busy={props.busy}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      onPress={props.onPress}
    >
      <Text class={variant() === "primary" ? "text-sm font-medium text-primary-foreground" : "text-sm font-medium text-foreground"}>
        {props.label}
      </Text>
    </BaseButton>
  );
}

type TextFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  mono?: boolean;
  returnKeyType?: "done" | "send";
  accessibilityDescribedBy?: ViewRef | null;
  inputRef?: (node: InputRef) => void;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  testID?: string;
};

export function TextField(props: TextFieldProps) {
  return (
    <BaseInput
      ref={props.inputRef}
      class={`${controlFrame} ${focusRing} min-w-0 flex-1 border bg-card py-1 text-sm text-foreground hover:bg-accent disabled:opacity-45`}
      classList={{
        "font-mono": props.mono !== false,
        "border-input": !props.invalid,
        "border-destructive": !!props.invalid,
      }}
      style={{ ...transition(), placeholderColor: token("muted-foreground") }}
      accessibilityLabel={props.label}
      accessibilityDescribedBy={props.accessibilityDescribedBy}
      accessibilityState={{ invalid: props.invalid }}
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      testID={props.testID}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      returnKeyType={props.returnKeyType ?? "done"}
      submitBehavior={props.onSubmit ? "submit" : "blurAndSubmit"}
      onChange={({ value }) => props.onChange(value)}
      onSubmit={props.onSubmit ? ({ text }) => props.onSubmit?.(text) : undefined}
    />
  );
}

type CommandInputProps = {
  label: string;
  placeholder: string;
  value: string;
  invalid?: boolean;
  inputRef?: (node: InputRef) => void;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  testID?: string;
};

export function CommandInput(props: CommandInputProps) {
  return (
    <TextField
      label={props.label}
      placeholder={props.placeholder}
      value={props.value}
      invalid={props.invalid}
      mono
      returnKeyType="send"
      inputRef={props.inputRef}
      onChange={props.onChange}
      onSubmit={props.onSubmit}
      testID={props.testID}
    />
  );
}

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  testID?: string;
};

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentOption<T>[];
  value: T | null;
  disabled?: boolean;
  label: string;
  accessibilityDescribedBy?: ViewRef | null;
  onChange: (value: T) => void;
  testID?: string;
};

const TRACK_INSET = 4;

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const trackWidth = signal(0);
  const thumbX = createAnimatedValue(0);
  let settled = false;

  const selectedIndex = () => props.options.findIndex((option) => option.value === props.value);
  const segmentWidth = () => {
    const count = props.options.length;
    const inner = trackWidth() - TRACK_INSET * 2;
    return count > 0 && inner > 0 ? inner / count : 0;
  };

  effect(() => {
    const index = selectedIndex();
    const width = segmentWidth();
    if (index < 0 || width <= 0) {
      settled = false;
      return;
    }
    const target = index * width;
    if (!settled || reduceMotion()) {
      thumbX.set(target);
      settled = true;
    } else {
      void thumbX.timing(target, { duration: motion.segment, easing: motion.segmentEase });
    }
  });

  return (
    <RadioGroup
      axis="horizontal"
      accessibilityLabel={props.label}
      accessibilityDescribedBy={props.accessibilityDescribedBy}
      testID={props.testID}
      class="relative min-h-9 min-w-0 flex-1 flex-row items-stretch rounded-(--radius-panel) bg-track p-1"
      classList={{ "opacity-45": !!props.disabled }}
      onLayout={({ bounds }) => trackWidth.set(bounds.size.width)}
    >
      <If when={selectedIndex() >= 0 && segmentWidth() > 0}>
        <View
          accessibilityElementsHidden
          class="absolute top-1 bottom-1 left-1 rounded-(--radius) bg-card"
          style={{
            pointerEvents: "none",
            width: segmentWidth(),
            transform: [{ translateX: thumbX }],
          }}
        />
      </If>
      <Each of={props.options} key={(option) => option.value}>
        {(option) => (
          <Radio
            checked={props.value === option().value}
            disabled={props.disabled}
            testID={option().testID}
            class={`${focusRing} group min-w-0 flex-1 items-center justify-center rounded-(--radius) px-2 py-1 hover:bg-accent/50 active:bg-accent-pressed/60 checked:hover:bg-transparent checked:active:bg-transparent`}
            style={transition()}
            onChange={({ checked }) => {
              if (checked && !props.disabled) props.onChange(option().value);
            }}
          >
            <Text
              class={`line-clamp-1 text-sm ${
                props.value === option().value ? "font-medium text-foreground" : "text-muted-foreground"
              }`}
            >
              {option().label}
            </Text>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
