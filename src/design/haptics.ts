import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import BestoHaptics, { type HapticKind } from "../../modules/besto-haptics";

const HAPTICS_KEY = "besto:haptics:v1";

/**
 * The app's haptics: one switch (Appearance → Haptics, on by default, kept on this phone) and a small vocabulary.
 *
 * Only a finger on the screen plays one: a press (`tap`), a tab or picker notch (`step`), a slider passing a value
 * (`tick`). Never call this from a network answer, an effect or a timer: a knock with nobody touching the phone
 * reads as a fault (the iOS app learned this on 16 Nov 2026 and dropped every outcome haptic).
 */
let enabled = true;
const listeners = new Set<() => void>();
void AsyncStorage.getItem(HAPTICS_KEY).then((value) => { if (value === "off") setStored(false); }).catch(() => undefined);

function setStored(next: boolean) {
  enabled = next;
  listeners.forEach((listener) => listener());
}

export function haptic(kind: HapticKind) {
  if (!enabled || !BestoHaptics) return;
  try { BestoHaptics.perform(kind); } catch { /* Haptics are never worth an error. */ }
}

export function setHapticsEnabled(next: boolean) {
  setStored(next);
  void AsyncStorage.setItem(HAPTICS_KEY, next ? "on" : "off").catch(() => undefined);
}

/** Whether the switch can do anything in this build, and where it is. */
export function useHapticsSetting() {
  const on = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => enabled);
  return { available: BestoHaptics != null, enabled: on, setEnabled: setHapticsEnabled };
}
