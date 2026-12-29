import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Easing, useSharedValue, withTiming } from "react-native-reanimated";

import { getSecondsLeft, lockNow, openApp } from "@/blocker";
import { BuyButton } from "@/buy-button";
import { CAT_RATIO, Cat } from "@/cat";
import { AWNING_HEIGHT, Awning, CREAM, ChaiGlass, Counter, FULL, Posts, Sign, Sky, Steam } from "@/chai-art";
import { EDGE, POSES, usePlaces } from "@/chai-stall";
import { RoundButton, TYPE } from "@/design";
import { Rise } from "@/motion";
import { TABULAR } from "@/player";
import { countdownText, useEverySecond } from "@/time";
import { Button, SafeArea } from "@/ui";

/** From here on it is more useful to buy time than to lock, because the apps lock by themselves soon. */
const NEARLY_OVER = 60;
const LARGEST_SIGN = 150;
const SMALLEST_SIGN = 92;
/** Long enough for the sign to hang below the lights. */
const ROPE = 36;

/** The break is a glass of chai, and it is empty when the time is up. */
function BreakGlass({ part }: { part: number }) {
  const { width, height, left, top } = usePlaces().breakGlass;
  const level = useSharedValue(part * FULL);
  useEffect(() => {
    level.set(withTiming(part * FULL, { duration: 1000, easing: Easing.linear }));
  }, [level, part]);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left, top, width, height }}>
      {part > 0 ? (
        <View className="absolute inset-x-0 items-center" style={{ top: -height * 0.14 }}>
          <Steam size={width * 0.2} />
        </View>
      ) : null}
      <ChaiGlass width={width} height={height} level={level} />
    </View>
  );
}

/** The stall where the chai was made, with the time that is left on a sign. */
export default function UnlockedScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { app, package: id } = useLocalSearchParams<{ app?: string; package?: string }>();
  const [total] = useState(getSecondsLeft);
  const secondsLeft = useEverySecond(getSecondsLeft);
  const over = secondsLeft <= 0;
  const places = usePlaces();
  const catTop = places.low - places.cat * CAT_RATIO;
  const room = catTop - places.awning - AWNING_HEIGHT;
  const sign = Math.min(LARGEST_SIGN, Math.max(SMALLEST_SIGN, room - ROPE - 16));
  const unlocked = app ? t("blocking.appUnlocked", { app }) : t("blocking.appsUnlocked");
  const goHome = () => router.replace("/");
  const canOpen = app !== undefined && id !== undefined && !over;
  const buyMore = (
    <BuyButton
      title={t("blocking.buyMore")}
      onPress={() =>
        router.replace({
          pathname: "/buy",
          params: { ...(app ? { app } : null), ...(id ? { package: id } : null) },
        })
      }
    />
  );

  return (
    <View className="flex-1 overflow-hidden bg-canvas">
      <Sky />
      <Posts top={places.awning} floor={places.low} />
      <Sign
        top={places.awning}
        width={places.width * 0.7}
        rope={Math.max(8, Math.min(ROPE, room - sign - 16))}
        height={sign}
        open={!over}
      >
        {over ? null : (
          <Text
            allowFontScaling={false}
            className="font-headline tracking-[-1px]"
            style={[TABULAR, { color: CREAM, fontSize: sign * 0.46, lineHeight: sign * 0.52 }]}
          >
            {countdownText(secondsLeft)}
          </Text>
        )}
        <Text
          numberOfLines={over ? 2 : 1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          className={`text-center ${over ? TYPE.headlineLarge : TYPE.title}`}
          style={{ color: CREAM }}
        >
          {over ? t("blocking.blockedAgain") : unlocked}
        </Text>
      </Sign>
      <View style={{ position: "absolute", left: EDGE, top: catTop }}>
        <Cat width={places.cat} {...POSES[over ? "asleep" : "pouring"]} />
      </View>
      <Awning width={places.width} top={places.awning} />
      <Counter top={places.low} />
      <BreakGlass part={total > 0 ? Math.max(0, secondsLeft) / total : 0} />

      <View className="absolute left-6 right-20" style={{ top: places.top + 12 }}>
        <Rise key={over ? "over" : "break"}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
            className={`text-ink ${TYPE.headlineLarge}`}
          >
            {t(over ? "blocking.breakOver" : "blocking.enjoy")}
          </Text>
          <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
            className={`text-ink ${TYPE.body}`}
          >
            {t(over ? "blocking.blockedAgainText" : "blocking.runsOnly")}
          </Text>
        </Rise>
      </View>
      <View className="absolute right-4" style={{ top: places.top + 8 }}>
        <RoundButton icon="x" label={t("common.close")} onPress={goHome} />
      </View>

      <SafeArea edges={["bottom"]} className="absolute inset-x-0 bottom-0 px-5 pb-6">
        <Rise order={2} className="gap-2">
          {canOpen ? <Button title={t("blocking.openApp", { app })} onPress={() => openApp(id)} /> : null}
          {over || secondsLeft <= NEARLY_OVER ? buyMore : null}
          {canOpen ? null : (
            <Button title={t("common.dashboard")} kind={over ? "secondary" : "primary"} onPress={goHome} />
          )}
          {secondsLeft > NEARLY_OVER ? (
            <Button
              title={t("blocking.lockNow")}
              icon="lock"
              kind="quiet"
              onPress={async () => {
                await lockNow();
                goHome();
              }}
            />
          ) : null}
        </Rise>
      </SafeArea>
    </View>
  );
}
