import { useStrings } from "../../../data/languages";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Icon, useUI } from "../../../design/ui";
import { ScreenHeader } from "../../../components/screen-header";
import { RatingScale } from "../../../components/rating-scale";
import { LoadingSpinner } from "../../../components/loading-spinner";
import { currentUserId } from "../../../data/auth";
import { useNoticeActions } from "../../../data/app-data";
import { loadAnimeDetail, peekAnimeDetail } from "../../../data/title-page-cache";
import { loadMyReview, reviewDraftError, saveMyReview, REVIEW_BODY_MIN, REVIEW_SUMMARY_MAX, type ReviewDraft } from "../../../data/reviews";
import { messageOf } from "../../../data/error-message";

/**
 * Write or edit the member's AniList review of a title. AniList's rules apply: a 20–120 character summary, at least
 * 2,200 characters of review and a score. It is published on AniList under their account.
 */
export default function WriteReview() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const mediaId = Number(id);
  const { showNotice } = useNoticeActions();
  const userId = currentUserId();
  const [title, setTitle] = useState(() => peekAnimeDetail(mediaId)?.anime.title ?? "");
  const [reviewId, setReviewId] = useState<string | undefined>();
  const [draft, setDraft] = useState<ReviewDraft>({ summary: "", body: "", score: 7, private: false });
  const [loading, setLoading] = useState(Boolean(userId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void loadAnimeDetail(mediaId).then((detail) => { if (active && detail) setTitle(detail.anime.title); }).catch(() => undefined);
    if (!userId) return () => { active = false; };
    void loadMyReview(userId, mediaId)
      .then((review) => { if (active && review) { setReviewId(review.id); setDraft({ summary: review.summary, body: review.content, score: review.score ?? 7, private: review.private }); } })
      .catch(() => { if (active) setError("Your review could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mediaId, userId]);

  const problem = reviewDraftError(draft);
  async function publish() {
    if (problem) { setError(problem); return; }
    setSaving(true); setError("");
    try {
      const saved = await saveMyReview(mediaId, draft, reviewId);
      showNotice(t(reviewId ? "Review updated on AniList" : "Review published on AniList"));
      router.replace({ pathname: "/anime/[id]/review/[reviewId]" as never, params: { id: String(mediaId), reviewId: saved.id } } as never);
    } catch (cause) { setError(messageOf(cause, "Your review could not be published.")); }
    finally { setSaving(false); }
  }

  const field = { padding: 14, borderRadius: 12, backgroundColor: c.surface, color: c.text, fontSize: 16, lineHeight: 23, borderWidth: 1, borderColor: c.border } as const;
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title={reviewId ? "Edit Review" : "Write a Review"} backLabel="Go back" />
    {loading ? <LoadingSpinner label="Loading your review" /> : !userId ? <View style={{ padding: 20 }}><Text style={s.body}>{t("Sign in with AniList to write a review.")}</Text></View> :
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 30 + insets.bottom, maxWidth: 620, width: "100%", alignSelf: "center" }}>
          {!!title && <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>}
          <View style={{ gap: 6 }}>
            <Text style={s.cardTitle}>{t("Summary")}</Text>
            <TextInput accessibilityLabel={t("Review summary")} value={draft.summary} onChangeText={(summary) => setDraft({ ...draft, summary })} maxLength={REVIEW_SUMMARY_MAX} placeholder={t("Your review in one sentence")} placeholderTextColor={c.muted} style={field} />
            <Text style={[s.small, { textAlign: "right" }]}>{draft.summary.trim().length}/{REVIEW_SUMMARY_MAX}</Text>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={s.cardTitle}>{t("Review")}</Text>
            <TextInput accessibilityLabel={t("Review")} multiline value={draft.body} onChangeText={(body) => setDraft({ ...draft, body })} placeholder={t("What worked, what didn't, and who it is for. Wrap spoilers in ~! and !~.")} placeholderTextColor={c.muted} style={[field, { minHeight: 260, textAlignVertical: "top" }]} />
            <Text style={[s.small, { textAlign: "right", color: draft.body.trim().length >= REVIEW_BODY_MIN ? c.accent : c.muted }]}>{draft.body.trim().length.toLocaleString()} / {REVIEW_BODY_MIN.toLocaleString()} {t("minimum")}</Text>
          </View>
          <RatingScale value={draft.score} onChange={(score) => setDraft({ ...draft, score })} step={0.5} label={t("Score")} />
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: draft.private }} onPress={() => setDraft({ ...draft, private: !draft.private })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, opacity: pressed ? 0.7 : 1 })}>
            <Icon name={draft.private ? "checkbox" : "square-outline"} size={22} color={draft.private ? c.accent : c.muted} />
            <View style={{ flex: 1 }}><Text style={s.body}>{t("Private")}</Text><Text style={s.small}>{t("Only you can see it on AniList")}</Text></View>
          </Pressable>
          {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error}</Text>}
          <Button title={t(saving ? "Publishing…" : reviewId ? "Update on AniList" : "Publish on AniList")} onPress={() => void publish()} disabled={saving || Boolean(problem)} />
        </ScrollView>
      </KeyboardAvoidingView>}
  </SafeAreaView>;
}
