import { StyleSheet, View } from "react-native";
import { useUI } from "../design/ui";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";

/** Fits inside the feed's bottom clearance while the next page is fetched. */
export function FeedPageSkeleton() {
  return <LoadingGroup label="Loading more posts" style={{ height: 48, flexDirection: "row", alignItems: "center", gap: 11 }}>
    <SkeletonBlock style={{ width: 30, height: 30, borderRadius: 15 }} />
    <View style={{ flex: 1, gap: 6 }}>
      <SkeletonBlock sweepOffset={41} style={{ width: "56%", height: 10, borderRadius: 5 }} />
      <SkeletonBlock sweepOffset={41} style={{ width: "37%", height: 9, borderRadius: 4 }} />
    </View>
  </LoadingGroup>;
}

/** Posts drawn as grey shapes while the first page loads. */
export function FeedSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  const { c } = useUI();
  return <LoadingGroup label={label}>
    {Array.from({ length: rows }, (_, row) => {
      const offset = row * 12;
      return <View key={row} style={{ flexDirection: "row", gap: 11, marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
        <SkeletonBlock sweepOffset={offset} style={{ width: 40, height: 40, borderRadius: 20 }} />
        <View style={{ flex: 1, gap: 8, paddingTop: 4 }}>
          <SkeletonBlock sweepOffset={47 + offset} style={{ width: row % 2 ? "41%" : "52%", height: 11, borderRadius: 5 }} />
          <SkeletonBlock sweepOffset={47 + offset} style={{ width: row % 2 ? "88%" : "96%", height: 10, borderRadius: 5 }} />
          {row % 2 === 0 && <SkeletonBlock sweepOffset={47 + offset} style={{ width: "62%", height: 10, borderRadius: 5 }} />}
        </View>
      </View>;
    })}
  </LoadingGroup>;
}
