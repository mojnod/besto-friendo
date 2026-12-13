import { jsxRuntime, loadModule } from "./chart-mocks.mjs";

export const { LibraryControls } = loadModule("src/components/library-controls.tsx", {
  "../data/languages": { useStrings: () => key => key },
  "react/jsx-runtime": jsxRuntime,
  "react-native": { Keyboard: { dismiss() {} }, View: "View", Text: "Text", TextInput: "TextInput", Pressable: "Pressable", ScrollView: "ScrollView" },
  "../design/ui": { Icon: "Icon", useUI: () => ({ c: {} }) },
  "./app-ui": { FilterButton: "FilterButton", FilterMenu: "FilterMenu" },
});
