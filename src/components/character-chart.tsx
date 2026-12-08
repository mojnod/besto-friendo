import { memo, type ReactNode, type Ref } from "react";
import { Pressable, Text, View } from "react-native";
import Reanimated from "react-native-reanimated";
import { router } from "expo-router";
import { CoverImage } from "./cover-image";
import { LoadMoreFooter } from "./loading-spinner";
import { Icon, useUI } from "../design/ui";
import type { ChartCharacter } from "../data/anilist/characters";
import type { ExploreListLayout } from "./explore-lists";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

const CharacterRow = memo(function CharacterRow({ item, index, onFavourite }: { item: ChartCharacter; index: number; onFavourite: (item: ChartCharacter) => void }) {
  const { c, s } = useUI();
  const media = item.media;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Rank ${index + 1}, ${item.name}${media ? `, from ${media.title}` : ""}`}
      accessibilityHint={`Opens ${item.name}'s page`}
      onPress={() => router.push({ pathname: "/character/[id]" as never, params: { id: String(item.id) } } as never)}
      style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 11, opacity: pressed ? 0.65 : 1 })}
    >
      <Text style={[s.small, { width: 23, textAlign: "center", color: index < 3 ? c.accent : c.muted, fontWeight: "800" }]}>{index + 1}</Text>
      <View style={{ width: 52, height: 73, borderRadius: 6, overflow: "hidden", backgroundColor: c.surface }}>
        <CoverImage uri={item.image} width={52} style={{ width: "100%", height: "100%" }} />
      </View>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]}>{item.name}</Text>
        {!!item.nativeName && item.nativeName !== item.name && <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{item.nativeName}</Text>}
        {!!media && <Text numberOfLines={1} style={s.small}>{media.title}</Text>}
      </View>
    </Pressable>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.isFavourite ? `Remove ${item.name} from your favourites` : `Add ${item.name} to your favourites`}
      accessibilityState={{ selected: item.isFavourite }}
      onPress={() => onFavourite(item)}
      hitSlop={6}
      style={({ pressed }) => ({ minWidth: 52, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 3, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={item.isFavourite ? "heart" : "heart-outline"} size={20} color={item.isFavourite ? c.accent : c.muted} />
      <Text style={[s.small, { fontSize: 11, fontWeight: "700", color: item.isFavourite ? c.accent : c.muted }]}>{compact.format(item.favourites)}</Text>
    </Pressable>
  </View>;
});

/** Home → Charts → Characters: AniList's most favourited characters, a page of 50 at a time. */
export function CharacterChart({ items, loadingMore, header, empty, layout, listRef, onEndReached, onFavourite }: {
  items: ChartCharacter[];
  loadingMore: boolean;
  header: ReactNode;
  empty: ReactNode;
  layout: ExploreListLayout;
  listRef?: Ref<unknown>;
  onEndReached: () => void;
  onFavourite: (item: ChartCharacter) => void;
}) {
  return <Reanimated.FlatList<ChartCharacter> showsVerticalScrollIndicator={false} ref={listRef as never} {...layout} data={items}
    keyExtractor={(item) => String(item.id)}
    renderItem={({ item, index }) => <CharacterRow item={item} index={index} onFavourite={onFavourite} />}
    onEndReached={onEndReached} onEndReachedThreshold={0.6}
    ListHeaderComponent={<View style={{ gap: 8, paddingBottom: 12 }}>{header}</View>}
    ListEmptyComponent={<View>{empty}</View>}
    ListFooterComponent={<LoadMoreFooter loading={loadingMore} />} />;
}
