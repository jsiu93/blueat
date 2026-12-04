/**
 * [INPUT]: NSH List、动效词元及页面传入的日志、视口模式、滚动回调与意图显示状态。
 * [OUTPUT]: 整行对齐的日志视图（WireLog）、连接状态与地址、指令反馈及按意图显示的容器。
 * [POS]: ui 的诊断与状态表面。外层固定内距与滚动视口分离，支持独立滚动和父视口单滚动两种模式。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { createMotion, effect, List, signal, Text, View, type JSX, type ListRef, type ScrollEvent } from "nsh";
import { reveal, transition } from "./motion";

export type LogEntry = { id: number; time: string; direction: "TX" | "RX"; bytes: string };
export const LOG_ROW_HEIGHT = 24;
const PANEL_PADDING_Y = 8;

export function WireLog(props: {
  entries: readonly LogEntry[];
  empty: string;
  label: string;
  viewport?: "own" | "parent";
  initialScrollAtEnd?: boolean;
  listRef?: (node: ListRef) => void;
  onScroll?: (event: ScrollEvent) => void;
  testID?: string;
}) {
  const panelHeight = signal(0);
  const usesParent = props.viewport === "parent";

  // 独立滚动时按 24 pt 整行对齐内层视口，避免跟随末尾时首行顶部被裁切。
  const alignedHeight = () => {
    const inner = panelHeight() - PANEL_PADDING_Y * 2;
    return inner >= LOG_ROW_HEIGHT ? Math.floor(inner / LOG_ROW_HEIGHT) * LOG_ROW_HEIGHT : undefined;
  };

  return (
    <View
      class={usesParent
        ? "overflow-hidden rounded-(--radius-panel) bg-console py-2"
        : "min-h-0 flex-1 overflow-hidden rounded-(--radius-panel) bg-console py-2"}
      onLayout={usesParent ? undefined : ({ bounds }) => panelHeight.set(bounds.size.height)}
    >
      <List
        ref={props.listRef}
        viewport={props.viewport ?? "own"}
        class={usesParent ? "min-h-12" : "min-h-0"}
        style={usesParent ? undefined : (alignedHeight() ? { height: alignedHeight() } : { flex: 1 })}
        accessibilityLabel={props.label}
        testID={props.testID}
        each={props.entries}
        keyExtractor={(entry) => String(entry.id)}
        estimatedItemSize={LOG_ROW_HEIGHT}
        initialScrollAtEnd={usesParent ? false : (props.initialScrollAtEnd ?? true)}
        maintainVisibleContentPosition={usesParent ? undefined : { autoscrollToBottomThreshold: LOG_ROW_HEIGHT }}
        onScroll={props.onScroll}
        empty={<Text class="px-3 py-2 text-sm text-muted-foreground">{props.empty}</Text>}
      >
        {(entry) => (
          <View class="h-6 flex-row items-center gap-2 px-3">
            <Text class="w-24 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{entry().time}</Text>
            <Text class="w-5 shrink-0 font-mono text-xs font-medium text-muted-foreground">
              {entry().direction}
            </Text>
            <Text class="min-w-0 flex-1 font-mono text-xs text-foreground">{entry().bytes}</Text>
          </View>
        )}
      </List>
    </View>
  );
}

const dotTone = { idle: "bg-muted-foreground", working: "bg-connecting", connected: "bg-connected" } as const;

export function LinkStatus(props: { label: string; tone: keyof typeof dotTone; address: string | null; addressLabel: string }) {
  const labelMotion = createMotion();
  let prior = props.tone;
  effect(() => {
    const next = props.tone;
    if (prior !== next) void labelMotion.play(reveal);
    prior = next;
  });

  return (
    <View class="max-w-32 shrink-0 flex-row items-center gap-2 sm:max-w-52">
      <View class={`size-2 rounded-full ${dotTone[props.tone]}`} style={transition()} accessibilityElementsHidden />
      <View class="min-w-0 shrink" style={labelMotion.style}>
        <Text class="text-sm text-muted-foreground" accessibilityLiveRegion="polite">{props.label}</Text>
        <If when={props.address}>
          <Text class="font-mono text-xs text-muted-foreground" accessibilityLabel={`${props.addressLabel} ${props.address}`}>
            {props.address}
          </Text>
        </If>
      </View>
    </View>
  );
}

const feedbackTone = {
  waiting: "text-muted-foreground",
  error: "font-medium text-destructive",
  reply: "font-mono font-medium text-primary",
} as const;

export function Feedback(props: { text: string; tone: keyof typeof feedbackTone; testID?: string }) {
  const entrance = createMotion({ enter: reveal });
  let prior = props.tone;
  effect(() => {
    const next = props.tone;
    if (prior !== next) void entrance.play(reveal);
    prior = next;
  });
  return (
    <View style={entrance.style} testID={props.testID}>
      <Text class={`text-sm ${feedbackTone[props.tone]}`} accessibilityLiveRegion="polite">
        {props.text}
      </Text>
    </View>
  );
}

/** 保持次要操作在布局与键盘顺序中的稳定槽位，按指针或焦点意图平滑显隐。 */
export function IntentReveal(props: { visible: boolean; testID?: string; children: JSX.Element }) {
  return (
    <View
      testID={props.testID}
      style={{
        ...transition(),
        opacity: props.visible ? 1 : 0,
      }}
    >
      {props.children}
    </View>
  );
}
