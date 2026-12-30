import { useQuery } from "@tanstack/react-query";
import { getInstalledApps, setBlockedApps } from "expo-app-blocker";

import { APPS, useSettings } from "@/settings";
import type { AddedApp } from "@/settings";
import { DAY_MS, dayInIndia } from "@/time";

export type PhoneApp = Pick<AddedApp, "id" | "name" | "icon">;

/**
 * Never offered. These are needed for calls, messages and alarms, and to use the phone at all. Without the settings
 * nobody could turn the blocker off again.
 */
const NEVER =
  /dialer|incallui|contacts|messaging|\.mms|deskclock|alarmclock|clockpackage|\.settings$|emergency|launcher|com\.playcosi\./;

/** The apps that most people lose time in. The first ones are offered first. */
const OFTEN_LOCKED = [
  "com.facebook.katana",
  "com.twitter.android",
  "com.reddit.frontpage",
  "com.instagram.barcelona",
  "com.netflix.mediaclient",
  "in.startv.hotstar",
  "in.mohalla.video",
  "com.eterno.shortvideos",
  "in.mohalla.sharechat",
  "com.pubg.imobile",
  "com.dts.freefiremax",
  "com.supercell.clashofclans",
  "com.king.candycrushsaga",
  "com.ludo.king",
  "com.chess",
  "com.discord",
  "com.pinterest",
  "tv.twitch.android.app",
  "com.amazon.avod.thirdpartyclient",
  "org.telegram.messenger",
  "com.whatsapp",
  "com.android.chrome",
];

export const canLock = (id: string) => !NEVER.test(id) && !APPS.some((app) => app.id === id);

/** Leaves out the ones that they took off before today. */
export const stillLocked = (added: ReadonlyArray<AddedApp>, today: string) =>
  added.filter(({ freeFrom }) => freeFrom === undefined || today < freeFrom);

export const oftenLocked = (apps: ReadonlyArray<PhoneApp>) =>
  OFTEN_LOCKED.flatMap((id) => apps.find((app) => app.id === id) ?? []);

/** Suggests up to `limit` commonly distracting apps that are installed and not locked yet. */
export const nextOfferedApps = (
  phoneApps: ReadonlyArray<PhoneApp>,
  locked: ReadonlyArray<Pick<AddedApp, "id">>,
  limit: number,
) =>
  oftenLocked(phoneApps)
    .filter(({ id }) => !locked.some((app) => app.id === id))
    .slice(0, limit);

/** The three built-in apps stay locked, and one already scheduled to come off tomorrow is done. */
export const canTakeOffFromShelf = (app: AddedApp) =>
  !APPS.some((other) => other.id === app.id) && app.freeFrom === undefined;

/** Height of the bottom curved unlock arch above the navigation bar at screen center. */
export const UNLOCK_ARCH_RISE = 114;
const ARCH_STROKE_PAD = 1.5;
const DROP_HIT_EXTRA = 28;
const DROP_NEAR_BAND = 160;

/** Circle radius of the full-width bottom arc so it spans cleanly from edge to edge. */
export const unlockArchCircleRadius = (screenWidth: number) => {
  "worklet";
  const sagitta = UNLOCK_ARCH_RISE - ARCH_STROKE_PAD;
  return sagitta / 2 + (screenWidth * screenWidth) / (8 * sagitta);
};

/** Distance from the curved edge of the bottom unlock arch (<= 0 means inside). */
const distanceToUnlockArch = (
  x: number,
  y: number,
  screenWidth: number,
  screenHeight: number,
  bottomInset: number,
) => {
  "worklet";
  const base = screenHeight - bottomInset;
  if (y >= base) {
    return -DROP_HIT_EXTRA;
  }
  const circleR = unlockArchCircleRadius(screenWidth);
  const cy = base - UNLOCK_ARCH_RISE + circleR;
  return Math.hypot(x - screenWidth / 2, cy - y) - (circleR + DROP_HIT_EXTRA);
};

/** Smooth 0..1 proximity as a dragged app approaches the bottom curved unlock zone. */
export const unlockZoneProximity = (
  x: number,
  y: number,
  screenWidth: number,
  screenHeight: number,
  bottomInset = 0,
) => {
  "worklet";
  const gap = distanceToUnlockArch(x, y, screenWidth, screenHeight, bottomInset);
  if (gap <= 0) {
    return 1;
  }
  if (gap >= DROP_NEAR_BAND) {
    return 0;
  }
  return 1 - gap / DROP_NEAR_BAND;
};

/** True when a finger at screen coordinates (x, y) is inside the bottom curved unlock zone. */
export const isInUnlockZone = (
  x: number,
  y: number,
  screenWidth: number,
  screenHeight: number,
  bottomInset = 0,
) => {
  "worklet";
  return distanceToUnlockArch(x, y, screenWidth, screenHeight, bottomInset) <= 0;
};

/** Tells the blocker which apps to stop. Call when the app opens too, because one can be free since midnight. */
export const syncApps = () => {
  const { addedApps, setAddedApps } = useSettings.getState();
  const locked = stillLocked(addedApps, dayInIndia(Date.now()));
  if (locked.length < addedApps.length) {
    setAddedApps(locked);
  }
  setBlockedApps([...APPS, ...locked].map(({ id }) => id));
};

const change = (update: (added: Array<AddedApp>) => Array<AddedApp>) => {
  const { addedApps, setAddedApps } = useSettings.getState();
  setAddedApps(update(addedApps));
  syncApps();
};

export const lockApp = ({ id, name, icon }: PhoneApp) =>
  change((added) => [{ id, name, icon }, ...added.filter((app) => app.id !== id)]);

/** Only for an app that was locked a moment ago. */
export const undoLock = (id: string) => change((added) => added.filter((app) => app.id !== id));

/** It stays locked for the rest of the day, so nobody can take it off just to open it. */
export const freeTomorrow = (id: string) =>
  change((added) =>
    added.map((app) => (app.id === id ? { ...app, freeFrom: dayInIndia(Date.now() + DAY_MS) } : app)),
  );

export const keepLocked = (id: string) =>
  change((added) => added.map((app) => (app.id === id ? { ...app, freeFrom: undefined } : app)));

/** Every app that is locked. The ones they added last come first. */
export const useLockedApps = (): Array<AddedApp> => [
  ...useSettings((settings) => settings.addedApps),
  ...APPS,
];

/** The apps on this phone that can be locked, by name. The list never leaves the phone. */
export const usePhoneApps = () =>
  useQuery({
    queryKey: ["phone-apps"],
    queryFn: async () => {
      const apps = await getInstalledApps();
      return apps.flatMap(({ packageName: id, name, iconBase64 }): Array<PhoneApp> =>
        canLock(id) ? [{ id, name, icon: iconBase64 ?? undefined }] : [],
      );
    },
    networkMode: "always",
    // Reading every icon takes the phone a moment.
    staleTime: 10 * 60_000,
  });
