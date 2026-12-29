import { Pressable, View } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { withUniwind } from "uniwind";

import { TYPE } from "@/design";
import { closeness, slideTo } from "@/sliding-pill";

const AnimatedText = withUniwind(Animated.Text);

/** How much of a title shows while its page is closed. It stays readable in both themes. */
const CLOSED = 0.5;

type TitleProps = { position: SharedValue<number>; slot: number; text: string };

function Title({ position, slot, text }: TitleProps) {
  const style = useAnimatedStyle(() => ({
    opacity: CLOSED + (1 - CLOSED) * closeness(position, slot),
  }));
  return (
    <AnimatedText
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={1.2}
      className={`text-ink ${TYPE.headlineLarge}`}
      style={style}
    >
      {text}
    </AnimatedText>
  );
}

/** Opens as soon as a finger touches it. The pages slide right then, also when the app is busy drawing the new one. */
function TitleButton({
  position,
  slot,
  text,
  selected,
  onOpen,
}: TitleProps & { selected: boolean; onOpen: () => void }) {
  const open = () => {
    if (!selected) {
      onOpen();
    }
  };
  const touch = useTapGesture({
    onBegin: () => {
      slideTo(position, slot);
      scheduleOnRN(open);
    },
  });
  return (
    <GestureDetector gesture={touch}>
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={text}
        accessibilityState={{ selected }}
        // Only a screen reader gets here without a touch.
        onPress={open}
        className="min-h-12 shrink justify-center"
      >
        <Title position={position} slot={slot} text={text} />
      </Pressable>
    </GestureDetector>
  );
}

/** The title of a tab with a few pages. Each page has its name here, and the open one is dark. */
export function TitleSwitch({
  titles,
  selected,
  position,
  onChange,
}: {
  titles: Array<string>;
  selected: number;
  position: SharedValue<number>;
  onChange: (slot: number) => void;
}) {
  return (
    <View accessibilityRole="tablist" className="shrink flex-row gap-4">
      {titles.map((text, slot) => (
        <TitleButton
          key={text}
          position={position}
          slot={slot}
          text={text}
          selected={slot === selected}
          onOpen={() => onChange(slot)}
        />
      ))}
    </View>
  );
}
