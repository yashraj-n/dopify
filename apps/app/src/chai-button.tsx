import { ImpactFeedbackStyle, NotificationFeedbackType, impactAsync, notificationAsync } from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, Text, View } from "react-native";
import { Keyframe, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getSecondsLeft } from "@/blocker";
import { BREAKS, KINDS, canPayWith, fitsToday, pickCoins, soldOutAt } from "@/break-price";
import type { BreakMinutes } from "@/break-price";
import { BuyButton } from "@/buy-button";
import { ChaiGlass, FULL } from "@/chai-art";
import { TYPE } from "@/design";
import { CURRENCIES, messageOf, useBuyTime } from "@/me";
import type { Me } from "@/me";
import { EASE, MotionView, useGrow } from "@/motion";
import { TABULAR } from "@/player";
import { Segmented } from "@/segmented";
import { useSettings } from "@/settings";
import { clockText, useEverySecond } from "@/time";
import { useStop } from "@/tour-stops";
import { Button, ErrorText } from "@/ui";

const LONGEST_SECONDS = BREAKS[1] * 60;
/** From the top of the screen to the menu, without the status bar. */
const MENU_TOP = 72;
const GLASS = { width: 96, height: 120 };
const SIZES: Record<BreakMinutes, number> = { 5: 0.68, 10: 1 };

const unfold = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.86 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE },
}).duration(220);

/** One glass, which is as big as the break in it. */
function Glass({ minutes, part }: { minutes: BreakMinutes; part: number }) {
  const level = useGrow(part * FULL, { duration: 500 });
  const size = useSharedValue(SIZES[minutes]);
  useEffect(() => {
    size.set(withTiming(SIZES[minutes], { duration: 300, easing: EASE }));
  }, [size, minutes]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: size.get() }] }));
  return (
    <MotionView style={[{ transformOrigin: "bottom" }, style]}>
      <ChaiGlass width={GLASS.width} height={GLASS.height} level={level} />
    </MotionView>
  );
}

/** Buys a break without leaving the page. */
function ChaiMenu({ me, onClose }: { me: Me; onClose: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  const buy = useBuyTime();
  const [chosen, setMinutes] = useState<BreakMinutes>(BREAKS[0]);
  const minutes = fitsToday(me, chosen) ? chosen : BREAKS[0];
  const soldOut = soldOutAt(me);

  const coins = pickCoins(me, minutes);
  const cost = coins.map((currency) => ({ currency, amount: me.prices[currency] }));
  const short = coins.length < KINDS[minutes];

  const earn = () => {
    onClose();
    router.navigate("/quick-add");
  };
  const pay = () => {
    buy.mutate(
      { minutes, coins, expectedCost: cost.reduce((sum, { amount }) => sum + amount, 0) },
      {
        // The glass at the top of the page then shows the break.
        onSuccess: () => {
          void notificationAsync(NotificationFeedbackType.Success);
          onClose();
        },
      },
    );
  };

  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        className="absolute inset-0 bg-scrim"
        onPress={onClose}
      />
      <MotionView
        entering={unfold}
        accessibilityViewIsModal
        className="absolute right-3 w-[248px] gap-3 rounded-[28px] border border-line bg-canvas p-4"
        style={{ top: top + MENU_TOP, transformOrigin: "top right" }}
      >
        <View className="items-center pb-2 pt-2">
          <Glass minutes={minutes} part={soldOut === undefined ? coins.length / KINDS[minutes] : 0} />
        </View>
        {soldOut === undefined ? (
          <>
            <Segmented
              quiet
              label={t("home.buyBreak")}
              options={BREAKS.filter((length) => fitsToday(me, length)).map((length) => ({
                id: length,
                label: t("gym.minutes", { amount: length }),
              }))}
              value={minutes}
              onChange={(length) => {
                if (!buy.isPending) {
                  void impactAsync(ImpactFeedbackStyle.Light);
                  setMinutes(length);
                }
              }}
            />
            {buy.isError ? <ErrorText>{messageOf(buy.error, t)}</ErrorText> : null}
            {short ? (
              <>
                <Text className={`text-center text-ink-soft ${TYPE.note}`}>
                  {t("blocking.kinds", { amount: KINDS[minutes] })}
                </Text>
                <Button title={t("blocking.earnFirst")} onPress={earn} />
              </>
            ) : (
              <BuyButton cost={cost} busy={buy.isPending} onPress={pay} />
            )}
          </>
        ) : (
          <View className="gap-1 pb-1">
            <Text accessibilityRole="header" className={`text-center text-ink ${TYPE.title}`}>
              {t("blocking.soldOut")}
            </Text>
            <Text className={`text-center text-ink-soft ${TYPE.note}`}>
              {t("blocking.soldOutNote", { minutes: soldOut })}
            </Text>
          </View>
        )}
      </MotionView>
    </Modal>
  );
}

/**
 * A glass that fills with every kind of coin they can pay with: two are a cutting, and three a full glass.
 * During a break it shows the time that is left.
 */
export function ChaiButton({ me }: { me: Me }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const secondsLeft = useEverySecond(getSecondsLeft);
  const heldBreak = useSettings((settings) => settings.heldBreak);
  const onBreak = secondsLeft > 0;
  const kinds = CURRENCIES.filter((coin) => canPayWith(me, coin)).length;
  const part = onBreak ? secondsLeft / LONGEST_SECONDS : kinds / KINDS[BREAKS[1]];
  const level = useGrow(Math.min(1, part) * FULL);
  const time = t("common.timeLeft", { time: clockText(secondsLeft) });
  return (
    <>
      <Pressable
        ref={useStop("chai")}
        accessibilityRole="button"
        accessibilityLabel={onBreak ? `${time}. ${t("blocking.buyMore")}` : t("home.buyBreak")}
        hitSlop={2}
        // A friend's challenge holds the break, and more time would be a way around it.
        onPress={() => (heldBreak ? router.navigate(`/challenge/${heldBreak.id}`) : setOpen(true))}
        className={`h-11 min-w-[44px] flex-row items-center justify-center gap-1.5 rounded-full border active:opacity-70 ${onBreak ? "border-wood-deep bg-wood pl-2.5 pr-3" : "border-line bg-card"}`}
      >
        <ChaiGlass width={20} height={24} level={level} />
        {onBreak ? (
          <Text
            maxFontSizeMultiplier={1.2}
            className="font-headline text-[15px] leading-5 text-on-brand"
            style={TABULAR}
          >
            {clockText(secondsLeft)}
          </Text>
        ) : null}
      </Pressable>
      {open ? <ChaiMenu me={me} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
