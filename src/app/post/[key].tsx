import { useLocalSearchParams } from "expo-router";
import { PostDetail } from "../../components/post-detail";

export default function Post() {
  const { key } = useLocalSearchParams<{ key?: string }>();
  const id = String(key ?? "");
  return <PostDetail key={id} id={id} />;
}
