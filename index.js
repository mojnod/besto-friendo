// The app's entry: Expo Router, plus the home screen widget's background handler and Settings screen (Android only).
import "expo-router/entry";
import { Platform } from "react-native";

if (Platform.OS === "android") {
  require("./src/data/social-alerts");
  const { registerWidgetTaskHandler, registerWidgetConfigurationScreen } = require("react-native-android-widget");
  const { widgetTaskHandler } = require("./src/widget/task-handler");
  const { UpNextConfigureScreen } = require("./src/widget/configure-screen");
  registerWidgetTaskHandler(widgetTaskHandler);
  registerWidgetConfigurationScreen(UpNextConfigureScreen);
}
