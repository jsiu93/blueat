/**
 * [INPUT]: NSH 布局与文本原语、清理生命周期与共享动效词元。
 * [OUTPUT]: 对齐轴线的表单字段行（FieldRow）与只读参数行（ReadonlyRow）。
 * [POS]: ui 的表单排版组件。管理提示与错误节点的读屏关联、滚动定位及 4 pt 网格对齐。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { cleanup, createMotion, effect, signal, Text, View, type JSX, type ViewRef } from "nsh";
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

function FieldStatus(props: {
  note: FieldNote;
  testID?: string;
  onNode?: (node: ViewRef | null) => void;
}) {
  const entrance = createMotion({ enter: reveal });
  let prior = `${props.note.tone}:${props.note.text}`;
  effect(() => {
    const next = `${props.note.tone}:${props.note.text}`;
    if (prior !== next) void entrance.play(reveal);
    prior = next;
  });
  cleanup(() => props.onNode?.(null));

  return (
    <View ref={(node) => props.onNode?.(node)} style={entrance.style} testID={props.testID}>
      <Text class={`text-xs ${noteTone[props.note.tone]}`} accessibilityLiveRegion="polite">
        {props.note.text}
      </Text>
    </View>
  );
}

function HintText(props: { text: string; onNode?: (node: ViewRef | null) => void }) {
  cleanup(() => props.onNode?.(null));
  return (
    <Text ref={(node) => props.onNode?.(node)} class="text-xs text-muted-foreground">
      {props.text}
    </Text>
  );
}

export function FieldRow(props: {
  label: string;
  hint?: string;
  note?: FieldNote | null;
  noteTestID?: string;
  rowRef?: (node: ViewRef) => void;
  children: (describedBy: () => ViewRef | null) => JSX.Element;
}) {
  const hintNode = signal<ViewRef | null>(null);
  const noteNode = signal<ViewRef | null>(null);
  const describedBy = () => noteNode() ?? hintNode();

  return (
    <View ref={props.rowRef} class="gap-1">
      <View class="flex-row items-center gap-3">
        <View class="w-28 shrink-0">
          <Text class="text-sm font-medium text-foreground">{props.label}</Text>
          <If when={props.hint}>
            {(hint) => <HintText text={hint()} onNode={hintNode.set} />}
          </If>
        </View>
        <View class="min-w-0 flex-1">
          {props.children(describedBy)}
        </View>
      </View>
      <If when={props.note}>
        {(note) => (
          <View class="flex-row gap-3">
            <View class="w-28 shrink-0" accessibilityElementsHidden />
            <View class="min-w-0 flex-1">
              <FieldStatus note={note()} testID={props.noteTestID} onNode={noteNode.set} />
            </View>
          </View>
        )}
      </If>
    </View>
  );
}

export function ReadonlyRow(props: {
  label: string;
  value: string | null;
  empty: string;
  mono?: boolean;
  note?: FieldNote | null;
  noteTestID?: string;
  testID?: string;
}) {
  return (
    <View class="gap-1">
      <View class="min-h-6 flex-row items-baseline gap-3">
        <Text class="w-28 shrink-0 text-sm text-muted-foreground">{props.label}</Text>
        <Text
          testID={props.testID}
          class={`min-w-0 flex-1 text-sm ${props.mono !== false ? "font-mono tabular-nums " : ""}${
            props.value ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {props.value ?? props.empty}
        </Text>
      </View>
      <If when={props.note}>
        {(note) => (
          <View class="flex-row gap-3">
            <View class="w-28 shrink-0" accessibilityElementsHidden />
            <View class="min-w-0 flex-1">
              <FieldStatus note={note()} testID={props.noteTestID} />
            </View>
          </View>
        )}
      </If>
    </View>
  );
}
