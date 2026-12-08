import { Redirect, useLocalSearchParams } from "expo-router";

/** Keep older /log links pointing at the same Library tab. */
export default function Log() {
  const { status } = useLocalSearchParams<{ status?: string }>();
  return <Redirect href={{ pathname: "/library", params: status ? { status } : {} }} />;
}
