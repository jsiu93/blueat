/**
 * [INPUT]: NSH Base 的 Select、应用主题和共享控件几何。
 * [OUTPUT]: 显示设备名称的桌面选框与分组列表。
 * [POS]: ui 的选框样式。NSH 保留键盘、焦点与弹层行为。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { Image, reduceMotion, signal, Text, token, View } from "nsh";
import { Select, type SelectItem } from "nsh/base";
import chevron from "../../assets/chevron-down.svg";
import { controlFrame, focusRing } from "./controls";
import { motion, transition } from "./motion";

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
  const open = signal(false);
  const popupStart = () => reduceMotion() ? undefined : {
    opacity: 0,
    transform: [{ translateY: -motion.distance }, { scale: motion.popupScale }],
  };

  return (
    <View class="min-w-0 flex-1">
      <Select
        items={props.items}
        value={props.value}
        open={open()}
        disabled={props.disabled}
        placeholder={props.placeholder}
        accessibilityLabel={props.label}
        testID={props.testID}
        cover={false}
        onChange={({ value }) => props.onChange(value)}
        onOpenChange={({ open: next }) => open.set(next)}
        popupClass="rounded-(--radius-popover) border border-input bg-popover p-1"
        popupStyle={{ ...transition(motion.popupEnter), transformOrigin: "top left" }}
        popupStartingStyle={popupStart()}
        popupEndingStyle={{ ...popupStart(), ...transition(motion.popupExit) }}
        itemClass="min-h-9 justify-center rounded-(--radius) px-3 py-1 font-mono text-sm text-popover-foreground hover:bg-accent focus:bg-accent selected:bg-accent-pressed active:bg-accent-pressed"
        groupClass="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground"
        trigger={
          <View
            class={`${controlFrame} ${focusRing} flex-row items-center gap-2 border border-input bg-card py-1 hover:bg-accent active:bg-accent-pressed disabled:opacity-45`}
            classList={{ "bg-accent-pressed": open() }}
            style={transition()}
          >
            <Text
              class={`min-w-0 flex-1 line-clamp-1 text-sm ${props.value ? "font-mono text-foreground" : "text-muted-foreground"}`}
              style={props.value ? { textOverflow: "ellipsis-middle" } : undefined}
            >
              {props.displayValue ?? props.placeholder}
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
