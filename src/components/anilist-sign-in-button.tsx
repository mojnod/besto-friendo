import { Button } from "../design/ui";

export function AniListSignInButton({ onPress, busy = false, disabled = false }: {
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return <Button title={busy ? "Waiting for AniList…" : "Sign in with AniList"} onPress={onPress} disabled={busy || disabled} />;
}
