import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { CoinText, QuietText } from "@/coins";
import { TYPE, useGoBack } from "@/design";
import { useGym, useGymClock } from "@/gym";
import { useMe, useReward } from "@/me";
import { READING_REWARD, WATER_REWARD } from "@/rewards";
import type { GymStatus } from "@/settings";
import { SheetScreen } from "@/sheet";
import { PeekingCat, Shelf, Thing } from "@/shelf";
import { useGlassWait } from "@/water";

function WaterPay() {
  const { data: me } = useMe();
  const reward = useReward();
  const wait = useGlassWait();
  const earns = me === undefined || me.water.glasses < me.water.cap;
  return wait ? (
    <QuietText>{wait.minutes}</QuietText>
  ) : (
    <CoinText currency="health" points={earns ? reward(WATER_REWARD) : 0} />
  );
}

function CallPay() {
  const calls = useMe().data?.calls;
  const reward = useReward();
  return calls ? (
    <CoinText currency="charisma" points={calls.paid < calls.limit ? reward(calls.reward) : 0} capped />
  ) : (
    <CoinText currency="charisma" />
  );
}

/** How long the session has been running, or what it pays when there is none. */
function GymTime({ status }: { status: GymStatus }) {
  const { t } = useTranslation();
  const reward = useReward();
  const { seconds, paidToday, running } = useGymClock(status);
  return running ? (
    <Text className={`text-strength ${TYPE.label}`} style={{ fontVariant: ["tabular-nums"] }}>
      {Math.floor(seconds / 60)} {t("units.min")}
    </Text>
  ) : (
    <CoinText currency="strength" points={paidToday ? 0 : reward(status.reward)} capped />
  );
}

function GymPay() {
  const { data: gym } = useGym();
  return gym ? <GymTime status={gym} /> : <CoinText currency="strength" />;
}

/** By then the sheet has covered almost all of its way. Building the pictures any sooner would make it stutter. */
const LANDED_MS = 130;

const useLanded = () => {
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLanded(true), LANDED_MS);
    return () => clearTimeout(timer);
  }, []);
  return landed;
};

export default function QuickAddScreen() {
  const { t } = useTranslation();
  const reward = useReward();
  const router = useRouter();
  const close = useGoBack();
  // The sheet comes up at once, and the cat and the pictures follow.
  const shown = useLanded();
  return (
    <SheetScreen swipeToClose peek={shown ? <PeekingCat /> : null} onClose={close}>
      <Text accessibilityRole="header" className={`text-ink ${TYPE.headline}`}>
        {t("quickAdd.title")}
      </Text>
      <View className="gap-5">
        <Shelf>
          <Thing
            order={0}
            shown={shown}
            name="todo"
            title={t("quickAdd.todo")}
            onPress={() => router.replace("/todo/new")}
          />
          <Thing
            order={1}
            shown={shown}
            name="water"
            title={t("quickAdd.water")}
            pay={<WaterPay />}
            onPress={() => router.replace("/water")}
          />
          <Thing
            order={2}
            shown={shown}
            name="book"
            title={t("quickAdd.read")}
            pay={<CoinText currency="mind" points={reward(READING_REWARD)} />}
            onPress={() => router.replace("/read")}
          />
        </Shelf>
        <Shelf>
          <Thing
            order={3}
            shown={shown}
            name="maths"
            title={t("maths.title")}
            pay={<CoinText currency="mind" />}
            onPress={() => router.replace("/maths")}
          />
          <Thing
            order={4}
            shown={shown}
            name="gym"
            title={t("quickAdd.gym")}
            pay={<GymPay />}
            onPress={() => router.replace("/gym")}
          />
          <Thing
            order={5}
            shown={shown}
            name="call"
            title={t("quickAdd.family")}
            pay={<CallPay />}
            onPress={() => router.replace("/call")}
          />
        </Shelf>
      </View>
    </SheetScreen>
  );
}
