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
  const url = Linking.useURL();
  const [returnBack] = useState(() => router.canGoBack());
  useEffect(() => {
    if (url) void completeSignIn(url).catch(() => undefined);
    if (returnBack) router.back();
  }, [url, returnBack]);
  return returnBack ? null : <Redirect href="/" />;
}
