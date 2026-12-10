import { useEffect, useState } from "react";
import * as Linking from "expo-linking";
import { Redirect, router } from "expo-router";
import { completeSignIn } from "../../data/session";

/**
 * AniList sends the member back to besto://auth/callback#access_token=... Usually the sign-in browser session
 * catches that link itself (session.ts); when Android hands it to the app instead (the member switched apps while
 * approving), this finishes the sign-in from the link, then goes back or home.
 */
export default function AuthCallback() {
  const url = Linking.useLinkingURL();
  const [returnBack] = useState(() => router.canGoBack());
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let active = true;
    const finish = async () => {
      if (url) await completeSignIn(url, { fromCallback: true }).catch(() => undefined);
    };
    void finish().finally(() => {
      if (!active) return;
      if (returnBack) router.back();
      else setSettled(true);
    });
    return () => { active = false; };
  }, [url, returnBack]);

  return returnBack || !settled ? null : <Redirect href="/" />;
}
