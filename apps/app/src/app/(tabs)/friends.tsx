import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useFriends } from "@/friends";
import { FriendsView, hasNobody } from "@/friends-view";
import { RanksView } from "@/ranks-view";
import { useSlide } from "@/sliding-pill";
import { TitleSwitch } from "@/title-switch";
import { SafeArea } from "@/ui";

/** One of the pages that lie side by side. It moves with the title above it. */
function Page({
  position,
  slot,
  open,
  children,
}: {
  position: SharedValue<number>;
  slot: number;
  open: boolean;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: `${(slot - position.get()) * 100}%` }],
  }));
  return (
    <Animated.View
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      pointerEvents={open ? "auto" : "none"}
      style={[StyleSheet.absoluteFill, style]}
    >
      {children}
    </Animated.View>
  );
}

/** Long enough for the tab to slide in and for the first page to show. */
const SETTLES_MS = 500;

/** Friends and ranks share a tab, and its title switches between them. */
export default function FriendsTab() {
  const { t } = useTranslation();
  const { data } = useFriends();
  // Ranks come first until there is somebody to show. Only on opening, so a new request never swaps the page.
  const [ranksFirst] = useState(data !== undefined && hasNobody(data));
  const [slot, setSlot] = useState(ranksFirst ? 1 : 0);
  // The other page is built soon after the tab opens, so it is there when somebody wants it. Then it stays.
  const [both, setBoth] = useState(false);
  const waits = useIsFocused() && !both;
  useEffect(() => {
    if (!waits) {
      return undefined;
    }
    const timer = setTimeout(() => setBoth(true), SETTLES_MS);
    return () => clearTimeout(timer);
  }, [waits]);
  const position = useSlide(slot);
  const change = (next: number) => {
    Keyboard.dismiss();
    setBoth(true);
    setSlot(next);
  };
  return (
    <SafeArea edges={["top"]} className="flex-1 bg-canvas">
      <View className="flex-row px-4 pt-5">
        <TitleSwitch
          titles={[t("friends.title"), t("ranks.title")]}
          selected={slot}
          position={position}
          onChange={change}
        />
      </View>
      <View className="flex-1 overflow-hidden">
        {both || slot === 0 ? (
          <Page position={position} slot={0} open={slot === 0}>
            <FriendsView />
          </Page>
        ) : null}
        {both || slot === 1 ? (
          <Page position={position} slot={1} open={slot === 1}>
            <RanksView />
          </Page>
        ) : null}
      </View>
    </SafeArea>
  );
}
