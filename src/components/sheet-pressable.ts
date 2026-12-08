import { Platform, Pressable } from "react-native";
import { Pressable as GesturePressable } from "react-native-gesture-handler";

// On Android, Reanimated's synchronous transforms can move a sheet without moving Fabric's touch targets.
export const SheetPressable = Platform.OS === "android" ? GesturePressable : Pressable;
