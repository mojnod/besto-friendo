import AsyncStorage from "@react-native-async-storage/async-storage";

export type ScheduleView = "List" | "Week";
const KEY = "besto-schedule-view.v1";

export async function loadScheduleView(): Promise<ScheduleView> {
  try { return await AsyncStorage.getItem(KEY) === "Week" ? "Week" : "List"; }
  catch { return "List"; }
}

export async function saveScheduleView(view: ScheduleView) {
  try { await AsyncStorage.setItem(KEY, view); }
  catch { /* The view choice still works for this visit. */ }
}
