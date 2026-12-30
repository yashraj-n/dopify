import { ImpactFeedbackStyle, impactAsync } from "expo-haptics";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import {
  interpolate,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, Line, LinearGradient, Path, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";

import { AppIcon } from "@/app-logos";
import { useColor } from "@/colors";
import { TYPE } from "@/design";
import {
  UNLOCK_ARCH_RISE,
  canTakeOffFromShelf,
  isInUnlockZone,
  unlockArchCircleRadius,
  unlockZoneProximity,
} from "@/locked-apps";
import { MotionView } from "@/motion";
import { APPS } from "@/settings";
import type { AddedApp } from "@/settings";
import { Icon } from "@/ui";

/** Wide enough for a name such as Instagram. */
export const LOCKED_TILE_WIDTH = 72;
const LONG_PRESS_MS = 250;
const GHOST_ICON_SIZE = 56;
const GHOST_WIDTH = 108;
const GHOST_LIFT_Y = 62;
/** Extra fill below the bottom edge so spring overshoot and proximity lift never expose a seam. */
const ARCH_OVERSCAN = 18;

// Shared UI-thread drag state so dragging stays locked to 60fps without React re-renders.
const dragX = makeMutable(0);
const dragY = makeMutable(0);
const dragNear = makeMutable(0);
const dragOver = makeMutable(0);
const dragTilt = makeMutable(0);

const useAppDrag = create<{ app: AddedApp | undefined }>(() => ({ app: undefined }));

const clearDrag = (id?: string) => {
  const current = useAppDrag.getState().app;
  if (id === undefined || current?.id === id) {
    useAppDrag.setState({ app: undefined });
    dragNear.set(0);
    dragOver.set(0);
    dragTilt.set(0);
  }
};

const hapticLight = () => {
  void impactAsync(ImpactFeedbackStyle.Light);
};
const hapticMedium = () => {
  void impactAsync(ImpactFeedbackStyle.Medium);
};
const hapticHeavy = () => {
  void impactAsync(ImpactFeedbackStyle.Heavy);
};

/** Full-width circular arc rising cleanly from the bottom bar with Dopify's hairline surface finish. */
function BottomArcSvg({
  id,
  width,
  bottomInset,
  topFill,
  topOpacity,
  bottomFill,
  bottomOpacity,
  stroke,
  strokeWidth,
  strokeOpacity,
}: {
  id: string;
  width: number;
  bottomInset: number;
  topFill: string;
  topOpacity: number;
  bottomFill: string;
  bottomOpacity: number;
  stroke: string;
  strokeWidth: number;
  strokeOpacity: number;
}) {
  const height = UNLOCK_ARCH_RISE + bottomInset + ARCH_OVERSCAN;
  const circleR = unlockArchCircleRadius(width);
  const rim = `M 0 ${UNLOCK_ARCH_RISE} A ${circleR} ${circleR} 0 0 1 ${width} ${UNLOCK_ARCH_RISE}`;
  const fill = `${rim} L ${width} ${height} L 0 ${height} Z`;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={topFill} stopOpacity={topOpacity} />
          <Stop offset="1" stopColor={bottomFill} stopOpacity={bottomOpacity} />
        </LinearGradient>
      </Defs>
      <Path d={fill} fill={`url(#${id})`} />
      <Path d={rim} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeOpacity={strokeOpacity} />
    </Svg>
  );
}

/** Lucide-matched trash icon whose lid tilts open smoothly on the UI thread when armed. */
function AnimatedTrashGlyph({
  color,
  open,
  reducedMotion,
}: {
  color: string;
  open: SharedValue<number>;
  reducedMotion: boolean;
}) {
  const lidStyle = useAnimatedStyle(() => {
    const progress = reducedMotion ? 0 : open.get();
    return {
      transform: [
        { translateX: interpolate(progress, [0, 1], [0, -1.2]) },
        { translateY: interpolate(progress, [0, 1], [0, -2.6]) },
        { rotate: `${interpolate(progress, [0, 1], [0, -22])}deg` },
      ],
    };
  });

  return (
    <View className="h-[22px] w-[22px] items-center justify-center">
      <Svg width={22} height={22} viewBox="0 0 24 24" style={StyleSheet.absoluteFill}>
        <Path
          d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
          fill="none"
          stroke={color}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Line x1={10} y1={11} x2={10} y2={17} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
        <Line x1={14} y1={11} x2={14} y2={17} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      </Svg>
      <MotionView style={[StyleSheet.absoluteFill, lidStyle]}>
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Path
            d="M3 6h18"
            fill="none"
            stroke={color}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            fill="none"
            stroke={color}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </MotionView>
    </View>
  );
}

/**
 * Root-level dimmed backdrop, translucent full-width bottom unlock arch, and floating dragged app ghost.
 * Mounted once above the tab bar so the active touch gesture is never clipped or interrupted.
 */
export function AppDragOverlay() {
  const app = useAppDrag((state) => state.app);
  if (!app) {
    return null;
  }
  return <ActiveOverlay app={app} />;
}

function ActiveOverlay({ app }: { app: AddedApp }) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const bar = useColor("bar");
  const card = useColor("card");
  const ink = useColor("ink");
  const onInk = useColor("on-ink");
  const lineDeep = useColor("line-deep");
  const bad = useColor("bad");
  const badSoft = useColor("bad-soft");
  const archHeight = UNLOCK_ARCH_RISE + bottom + ARCH_OVERSCAN;
  const targetX = width / 2;
  const targetY = height - bottom - UNLOCK_ARCH_RISE * 0.54;
  const enter = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (!reducedMotion) {
      enter.set(withSpring(1, { duration: 280, dampingRatio: 0.88 }));
    }
  }, [enter, reducedMotion]);

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: enter.get() * 0.85,
  }));

  const archStyle = useAnimatedStyle(() => {
    const near = dragNear.get();
    const armed = dragOver.get();
    const slide = interpolate(enter.get(), [0, 1], [archHeight + 12, 0]);
    const lift = reducedMotion ? 0 : -(near * 4 + armed * 6);
    return {
      transform: [{ translateY: slide + lift }],
    };
  });

  const restOpacity = useAnimatedStyle(() => ({
    opacity: 1 - dragOver.get(),
  }));

  const armedOpacity = useAnimatedStyle(() => ({
    opacity: dragOver.get(),
  }));

  const badgeStyle = useAnimatedStyle(() => {
    const near = dragNear.get();
    const armed = dragOver.get();
    const scale = reducedMotion ? 1 : 1 + near * 0.05 + armed * 0.14;
    const lift = reducedMotion ? 0 : interpolate(armed, [0, 1], [0, -3]);
    return {
      transform: [{ translateY: lift }, { scale }],
    };
  });

  const ghostStyle = useAnimatedStyle(() => {
    const near = dragNear.get();
    const armed = dragOver.get();
    const pull = reducedMotion ? 0 : armed * 0.22;
    const x = dragX.get() + (targetX - dragX.get()) * pull;
    const y = dragY.get() - GHOST_LIFT_Y + (targetY - (dragY.get() - GHOST_LIFT_Y)) * pull;
    const scale = reducedMotion ? 1 : interpolate(armed, [0, 1], [1.08 - near * 0.04, 0.78]);
    const opacity = interpolate(armed, [0, 1], [1, 0.85]);
    const tilt = reducedMotion ? 0 : dragTilt.get() * (1 - armed);
    return {
      opacity,
      transform: [
        { translateX: x - GHOST_WIDTH / 2 },
        { translateY: y },
        { rotate: `${tilt}deg` },
        { scale },
      ],
    };
  });

  const dropText = t("apps.dropToUnlock");

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <MotionView style={[StyleSheet.absoluteFill, scrimStyle]} className="bg-scrim" />

      <View className="absolute inset-x-0" style={{ bottom: -ARCH_OVERSCAN }}>
        <MotionView
          style={[
            {
              width,
              height: archHeight,
              paddingTop: 22,
              paddingBottom: Math.max(bottom, 12) + 8 + ARCH_OVERSCAN,
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            },
            archStyle,
          ]}
        >
          <View style={StyleSheet.absoluteFill}>
            <BottomArcSvg
              id="unlock-rest"
              width={width}
              bottomInset={bottom}
              topFill={bar}
              topOpacity={0.76}
              bottomFill={card}
              bottomOpacity={0.92}
              stroke={lineDeep}
              strokeWidth={1}
              strokeOpacity={0.9}
            />
          </View>
          <MotionView style={[StyleSheet.absoluteFill, armedOpacity]}>
            <BottomArcSvg
              id="unlock-armed"
              width={width}
              bottomInset={bottom}
              topFill={badSoft}
              topOpacity={0.86}
              bottomFill={badSoft}
              bottomOpacity={0.95}
              stroke={bad}
              strokeWidth={1.5}
              strokeOpacity={0.85}
            />
          </MotionView>

          <MotionView style={badgeStyle} className="h-12 w-12 items-center justify-center">
            <MotionView
              style={[StyleSheet.absoluteFill, restOpacity]}
              className="items-center justify-center rounded-full border border-line bg-card"
            >
              <AnimatedTrashGlyph color={ink} open={dragOver} reducedMotion={reducedMotion} />
            </MotionView>
            <MotionView
              style={[StyleSheet.absoluteFill, armedOpacity]}
              className="items-center justify-center rounded-full bg-bad"
            >
              <AnimatedTrashGlyph color={onInk} open={dragOver} reducedMotion={reducedMotion} />
            </MotionView>
          </MotionView>

          <View className="items-center justify-center">
            <MotionView style={restOpacity}>
              <Text numberOfLines={1} className={`px-8 text-center text-ink-soft ${TYPE.note}`}>
                {dropText}
              </Text>
            </MotionView>
            <MotionView
              style={[StyleSheet.absoluteFill, armedOpacity]}
              className="items-center justify-center"
            >
              <Text numberOfLines={1} className={`px-8 text-center text-bad ${TYPE.label}`}>
                {dropText}
              </Text>
            </MotionView>
          </View>
        </MotionView>
      </View>

      <MotionView
        style={[
          {
            position: "absolute",
            left: 0,
            top: 0,
            width: GHOST_WIDTH,
            alignItems: "center",
            gap: 6,
          },
          ghostStyle,
        ]}
      >
        <View className="rounded-[15px]" style={{ elevation: 14 }}>
          <AppIcon app={app} size={GHOST_ICON_SIZE} />
        </View>
        <View className="max-w-[120px] rounded-full border border-line bg-card/95 px-2.5 py-0.5">
          <Text numberOfLines={1} className={`text-ink ${TYPE.label}`}>
            {app.name}
          </Text>
        </View>
      </MotionView>
    </View>
  );
}

/** One app on Profile's locked shelf: tap to open Locked apps, or hold and drag down to take off extra apps. */
export function LockedAppTile({
  app,
  badge,
  onPress,
  onDropUnlock,
}: {
  app: AddedApp;
  badge: "none" | "lock" | "tomorrow";
  onPress: () => void;
  onDropUnlock: (app: AddedApp) => void;
}) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const isDragging = useAppDrag((state) => state.app?.id === app.id);
  const canDrag = canTakeOffFromShelf(app);
  const always = APPS.some((other) => other.id === app.id);
  const suppressPress = useRef(false);
  const suppressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasOver = useSharedValue(false);
  const shakeX = useSharedValue(0);

  const releasePressLater = (delayMs: number) => {
    clearTimeout(suppressTimer.current);
    suppressTimer.current = setTimeout(() => {
      suppressPress.current = false;
    }, delayMs);
  };

  useEffect(
    () => () => {
      clearTimeout(suppressTimer.current);
      clearDrag(app.id);
    },
    [app.id],
  );

  const startDrag = () => {
    suppressPress.current = true;
    clearTimeout(suppressTimer.current);
    hapticMedium();
    useAppDrag.setState({ app });
  };

  const endDrag = (dropped: boolean) => {
    clearDrag(app.id);
    if (dropped) {
      hapticHeavy();
      onDropUnlock(app);
    }
    releasePressLater(120);
  };

  const pan = usePanGesture({
    enabled: canDrag,
    activateAfterLongPress: LONG_PRESS_MS,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    onActivate: ({ absoluteX, absoluteY }) => {
      dragX.set(absoluteX);
      dragY.set(absoluteY);
      dragNear.set(unlockZoneProximity(absoluteX, absoluteY, width, height, bottom));
      dragTilt.set(0);
      wasOver.set(false);
      dragOver.set(0);
      scheduleOnRN(startDrag);
    },
    onUpdate: ({ absoluteX, absoluteY, velocityX }) => {
      dragX.set(absoluteX);
      dragY.set(absoluteY);
      dragNear.set(unlockZoneProximity(absoluteX, absoluteY, width, height, bottom));
      const targetTilt = Math.max(-7, Math.min(7, velocityX / 160));
      dragTilt.set(withTiming(targetTilt, { duration: 90 }));
      const inside = isInUnlockZone(absoluteX, absoluteY, width, height, bottom);
      if (inside !== wasOver.get()) {
        wasOver.set(inside);
        dragOver.set(withSpring(inside ? 1 : 0, { duration: 220, dampingRatio: 0.78 }));
        if (inside) {
          scheduleOnRN(hapticLight);
        }
      }
    },
    onDeactivate: ({ canceled, absoluteX, absoluteY }) => {
      const dropped = !canceled && isInUnlockZone(absoluteX, absoluteY, width, height, bottom);
      wasOver.set(false);
      dragNear.set(0);
      dragOver.set(0);
      dragTilt.set(0);
      scheduleOnRN(endDrag, dropped);
    },
  });

  const nudgeBuiltIn = () => {
    if (!always) {
      return;
    }
    suppressPress.current = true;
    hapticLight();
    if (!reducedMotion) {
      shakeX.set(
        withSequence(
          withTiming(-5, { duration: 45 }),
          withTiming(5, { duration: 45 }),
          withTiming(-3, { duration: 45 }),
          withTiming(0, { duration: 45 }),
        ),
      );
    }
    releasePressLater(220);
  };

  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.get() }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <MotionView style={[tileStyle, { opacity: isDragging ? 0.25 : 1 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            badge === "tomorrow" ? `${app.name}, ${t("apps.until")}` : `${app.name}, ${t("apps.title")}`
          }
          accessibilityHint={canDrag ? t("apps.holdToUnlock") : undefined}
          onPress={() => {
            if (!suppressPress.current) {
              onPress();
            }
          }}
          onLongPress={always ? nudgeBuiltIn : undefined}
          delayLongPress={LONG_PRESS_MS}
          className="items-center gap-2 active:opacity-70"
          style={{ width: LOCKED_TILE_WIDTH }}
        >
          <View>
            <AppIcon app={app} size={52} />
            {badge === "lock" ? (
              <View className="absolute -bottom-1.5 -right-1.5 h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-card bg-ink">
                <Icon name="lock" size={10} color="on-ink" />
              </View>
            ) : badge === "tomorrow" ? (
              <View className="absolute -bottom-1.5 -right-1.5 h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-card bg-strength">
                <Icon name="alarm-clock" size={10} color="on-ink" />
              </View>
            ) : null}
          </View>
          <Text numberOfLines={1} className={`text-ink-soft ${TYPE.label}`}>
            {app.name}
          </Text>
        </Pressable>
      </MotionView>
    </GestureDetector>
  );
}
