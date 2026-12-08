import { Dimensions } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";

/**
 * Phones stay upright; tablets and unfolded foldables turn freely.
 *
 * The manifest no longer fixes the orientation: Google Play flags android:screenOrientation="portrait" because
 * Android 16 ignores it on large screens anyway. So the app locks itself at run time instead, only where the
 * screen's shorter side is under 600dp (the usual line between phones and tablets), and lets go when it is wider.
 * A foldable crosses that line as it folds and unfolds, so the screen size is watched.
 */
export const TABLET_MIN_DP = 600;

type OrientationApi = Pick<typeof ScreenOrientation, "lockAsync" | "unlockAsync" | "OrientationLock">;

export function isPhoneScreen(width: number, height: number) {
  return Math.min(width, height) < TABLET_MIN_DP;
}

export function applyOrientation(width: number, height: number, api: OrientationApi = ScreenOrientation): Promise<void> {
  return (isPhoneScreen(width, height) ? api.lockAsync(api.OrientationLock.PORTRAIT_UP) : api.unlockAsync()).catch(() => undefined);
}

/** Applies the rule now and whenever the screen changes size. Returns the unsubscribe. */
export function keepPhonesUpright(api: OrientationApi = ScreenOrientation): () => void {
  let phone: boolean | null = null;
  const apply = (width: number, height: number) => {
    const next = isPhoneScreen(width, height);
    if (next === phone) return;
    phone = next;
    void applyOrientation(width, height, api);
  };
  const screen = Dimensions.get("screen");
  apply(screen.width, screen.height);
  const subscription = Dimensions.addEventListener("change", ({ screen: size }) => apply(size.width, size.height));
  return () => subscription.remove();
}
