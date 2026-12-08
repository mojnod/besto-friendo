import { requireOptionalNativeModule } from "expo";

export type HapticKind = "tap" | "step" | "tick" | "confirm" | "reject";

type BestoHapticsModule = { perform(kind: HapticKind): boolean };

/** Missing in Expo Go, on the web and in a development build made before this module existed. */
export default requireOptionalNativeModule<BestoHapticsModule>("BestoHaptics");
