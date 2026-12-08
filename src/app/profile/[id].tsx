import { useLocalSearchParams } from "expo-router";
import { ProfileScreen } from "../../components/profile-screen";

// Any member's profile, laid out exactly like your own.
export default function PublicProfilePage() {
  const { id, compare } = useLocalSearchParams<{ id?: string; compare?: string }>();
  return <ProfileScreen key={id ?? ""} routeId={id ?? ""} compareOnOpen={compare === "1"} />;
}
