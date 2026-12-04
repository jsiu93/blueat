/**
 * [INPUT]: NSH 布局与文本原语、共享动效词元。
 * [OUTPUT]: 对齐轴线的表单字段行（FieldRow）与只读参数行（ReadonlyRow）。
 * [POS]: ui 的表单排版组件。统一标签列宽、克制提示、只读展示与就地结果反馈。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { createMotion, effect, Text, View, type JSX, type ViewRef } from "nsh";
import { reveal } from "./motion";

export type FieldNote = {
  text: string;
  tone: "error" | "applied" | "muted";
};

const noteTone = {
  error: "font-medium text-destructive",
  applied: "font-medium text-primary",
  muted: "text-muted-foreground",
} as const;

function FieldStatus(props: { note: FieldNote; testID?: string; ref?: (node: ViewRef) => void }) {
  const entrance = createMotion({ enter: reveal });
  let prior = `${props.note.tone}:${props.note.text}`;
  effect(() => {
    const next = `${props.note.tone}:${props.note.text}`;
    if (prior !== next) void entrance.play(reveal);
    prior = next;
  });

  return (
    <View ref={props.ref} style={entrance.style} testID={props.testID}>
      <Text class={`text-xs ${noteTone[props.note.tone]}`} accessibilityLiveRegion="polite">
        {props.note.text}
      </Text>
    </View>
  );
}

export function FieldRow(props: {
  label: string;
  hint?: string;
  note?: FieldNote | null;
  noteTestID?: string;
  noteRef?: (node: ViewRef) => void;
  children: JSX.Element;
}) {
  return (
    <View class="flex-row items-start gap-3">
      <View class={`w-24 shrink-0 ${props.hint ? "pt-0.5" : "pt-2"}`}>
        <Text class="text-sm font-medium text-foreground">{props.label}</Text>
        <If when={props.hint}>
          <Text class="text-xs text-muted-foreground">{props.hint}</Text>
        </If>
      </View>
      <View class="min-w-0 flex-1 gap-1">
        {props.children}
        <If when={props.note}>
          {(note) => <FieldStatus note={note()} testID={props.noteTestID} ref={props.noteRef} />}
        </If>
      </View>
    </View>
  );
}

export function ReadonlyRow(props: {
  label: string;
  value: string | null;
  empty: string;
  mono?: boolean;
  testID?: string;
}) {
  return (
    <View class="min-h-6 flex-row items-baseline gap-3">
      <Text class="w-24 shrink-0 text-sm text-muted-foreground">{props.label}</Text>
      <Text
        testID={props.testID}
        class={`min-w-0 flex-1 text-sm ${props.mono !== false ? "font-mono tabular-nums " : ""}${
          props.value ? "text-foreground" : "text-muted-foreground"
        }`}
      >
        {props.value ?? props.empty}
      </Text>
    </View>
  );
}
