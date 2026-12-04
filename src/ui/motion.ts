/**
 * [INPUT]: DESIGN.md 的桌面动效清单和 NSH 动效类型。
 * [OUTPUT]: 控件过渡、分段滑块、浮层进退及状态进入的动效词元。
 * [POS]: ui 的动效词元。控件和状态反馈共用同一套时序。
 * [PROTOCOL]: 变更时更新此头部，然后检查 AGENTS.md
 */

import { reduceMotion, type MotionSpec } from "nsh";

export const motion = {
  feedback: 120,
  segment: 200,
  popupEnter: 180,
  popupExit: 120,
  distance: 4,
  pressScale: 0.97,
  popupScale: 0.97,
  ease: "ease-out",
  keyframeEase: "easeOut",
  segmentEase: "easeInOut",
} as const;

export function transition(duration: number = motion.feedback) {
  return {
    transitionProperty: "all",
    transitionDuration: reduceMotion() ? 0 : duration,
    transitionTimingFunction: motion.ease,
  };
}

export const reveal: MotionSpec = {
  duration: motion.feedback,
  easing: motion.keyframeEase,
  keyframes: { opacity: [0, 1], translateY: [motion.distance, 0] },
};
