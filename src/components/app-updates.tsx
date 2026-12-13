import { useStrings } from "../data/languages";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as Updates from "expo-updates";
import { RELOAD_SCREEN } from "../data/launch-update";
import { Icon, useUI } from "../design/ui";
import { InlineSpinner } from "./loading-spinner";

type Action = "check" | "download" | "restart";
const labels = { check: "Check for updates", download: "Download update", restart: "Restart to apply" };
const busyLabels = { check: "Checking for updates…", download: "Downloading update…", restart: "Restarting…" };

/** Read the same native state as the launch check. A downloaded bundle isn't running until reload. */
export function AppUpdates({ version }: { version?: string }) {
  const t = useStrings();
  const { c, s } = useUI();
  const state = Updates.useUpdates();
  const running = state.currentlyRunning;
  const checked = state.lastCheckForUpdateTimeSinceRestart;
  const [working, setWorking] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const disabled = __DEV__ || !Updates.isEnabled || running.isEmergencyLaunch;
  const busy = working ?? (state.isRestarting ? "restart" : state.isDownloading ? "download"
    : state.isChecking || state.isStartupProcedureRunning ? "check" : null);
  const action: Action = state.isUpdatePending ? "restart" : state.isUpdateAvailable ? "download" : "check";

  function status() {
    if (running.isEmergencyLaunch) return "Recovery mode · Automatic updates paused";
    if (disabled) return "EAS updates disabled";
    if (busy) return busyLabels[busy];
    if (state.isUpdatePending) return "Update downloaded · Restart required";
    if (state.isUpdateAvailable) return "Update available";
    if (error || state.checkError || state.downloadError) return "Couldn’t verify latest update";
    return checked ? "Up to date for this build" : "Not checked this session";
  }

  async function run() {
    if (disabled || busy) return;
    setWorking(action);
    setError("");
    try {
      if (action === "restart") {
        await Updates.reloadAsync(RELOAD_SCREEN);
      } else if (action === "download") {
        const result = await Updates.fetchUpdateAsync();
        if (!result.isNew && !result.isRollBackToEmbedded) setError("Download unavailable. Try again.");
      } else {
        const result = await Updates.checkForUpdateAsync();
        if (result.reason === Updates.UpdateCheckResultNotAvailableReason.UPDATE_PREVIOUSLY_FAILED) {
          setError("A newer update failed to launch on this device.");
        }
      }
    } catch {
      setError(action === "restart" ? "Close and reopen the app to apply the update."
        : "Check your connection and try again.");
    } finally {
      setWorking(null);
    }
  }

  return <View style={{ backgroundColor: c.surface, marginVertical: 12, borderRadius: 16, padding: 16, gap: 6 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text accessibilityRole="header" style={[s.cardTitle, { flex: 1 }]}>{t("App updates")}</Text>
      <Text style={s.small}>{[version, running.channel].filter(Boolean).join(" · ")}</Text>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {!disabled && busy && <InlineSpinner />}
      <Text accessibilityLiveRegion="polite" style={[s.body, { flex: 1, color: c.text }]}>{t(status())}</Text>
    </View>
    {(running.isEmbeddedLaunch || running.updateId) && <Text style={s.small}>{t(running.isEmbeddedLaunch ? "Built-in version" : "Running EAS update")}{running.createdAt ? ` · ${running.createdAt.toLocaleString()}` : ""}</Text>}
    {!!running.updateId && <Text selectable style={[s.small, { fontSize: 12 }]}>ID {running.updateId}</Text>}
    {!!checked && <Text style={s.small}>{t("Last checked")} {checked.toLocaleString()}</Text>}
    {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error}</Text>}
    {!disabled && <Pressable accessibilityRole="button" disabled={!!busy} accessibilityState={{ busy: !!busy, disabled: !!busy }}
      onPress={() => void run()} style={({ pressed }) => ({ minHeight: 44, marginTop: 4, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: c.accentSoft, opacity: busy || pressed ? 0.6 : 1 })}>
      <Icon name={action === "download" ? "cloud-download-outline" : "refresh"} color={c.accent} size={17} />
      <Text style={s.link}>{t(labels[action])}</Text>
    </Pressable>}
  </View>;
}
