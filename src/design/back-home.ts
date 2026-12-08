import { useCallback } from "react";
import { BackHandler } from "react-native";
import { router, useFocusEffect, useNavigation } from "expo-router";

type RouteState = { index?: number; routes: { name: string; state?: RouteState }[] };

/**
 * Whether going back from the top screen of this stack lands on Home: the screen below it is the tab
 * navigator, and its current tab is the first one. A tab navigator that has not stored a state yet is on
 * its first tab.
 */
export function homeIsBelow(state: RouteState | undefined): boolean {
  if (!state) return false;
  const below = state.routes[(state.index ?? state.routes.length - 1) - 1];
  if (!below || below.name !== "(tabs)") return false;
  const tabs = below.state;
  if (!tabs) return true;
  return tabs.routes[tabs.index ?? 0]?.name === "index";
}

/**
 * Keep the notifications and messages roots one back action away from Home. When Home is already
 * the screen underneath, nothing is intercepted: the stack's own swipe or back animation plays once and
 * lands there. Only when something else is underneath (another tab, or a link that opened this screen
 * first) is back redirected to Home, which costs a second transition.
 */
export function useBackToHome() {
  const navigation = useNavigation();
  const goHome = useCallback(() => router.dismissTo("/"), []);

  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (homeIsBelow(navigation.getState())) return false;
      goHome();
      return true;
    });
    const beforeRemove = navigation.addListener("beforeRemove", (event) => {
      const action = event.data.action.type;
      if (action !== "GO_BACK" && action !== "POP" && action !== "POP_TO_TOP") return;
      if (homeIsBelow(navigation.getState())) return;
      event.preventDefault();
      goHome();
    });
    return () => {
      back.remove();
      beforeRemove();
    };
  }, [goHome, navigation]));

  return goHome;
}
