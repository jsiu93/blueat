/**
 * [INPUT]: NSH Base 的 Button、Input，主题词元及共享动效。
 * [OUTPUT]: 桌面按钮、等宽输入框和共享控件几何。
 * [POS]: ui 的控件基线。调用方传入状态、文案和动作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { reduceMotion, Text, token } from "nsh";
import { Button as BaseButton, Input as BaseInput } from "nsh/base";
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

type InputProps = {
  label: string;
  placeholder: string;
  value: string;
  invalid?: boolean;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  testID?: string;
};

export function CommandInput(props: InputProps) {
  return (
    <BaseInput
      class={`${controlFrame} ${focusRing} min-w-0 flex-1 border bg-card py-1 font-mono text-sm text-foreground hover:bg-accent`}
      classList={{ "border-input": !props.invalid, "border-destructive": !!props.invalid }}
      style={{ ...transition(), placeholderColor: token("muted-foreground") }}
      accessibilityLabel={props.label}
      accessibilityState={{ invalid: props.invalid }}
      value={props.value}
      placeholder={props.placeholder}
      testID={props.testID}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      returnKeyType="send"
      submitBehavior="submit"
      onChange={({ value }) => props.onChange(value)}
      onSubmit={({ text }) => props.onSubmit(text)}
    />
  );
}
