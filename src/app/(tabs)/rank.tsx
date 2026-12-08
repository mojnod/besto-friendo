import { Redirect } from "expo-router";
// Keep old preview links working; anime charts now belong to Explore.
export default function ChartsRedirect() { return <Redirect href="/?section=Charts" />; }
