import { useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLibraryData } from "../data/app-data";
import { useStrings } from "../data/languages";
import { ratingTiers, smartPlacement, type Answer, type Candidate, type Tier } from "../data/placement";
import { displayScore, scoreScale, snapScore, useScoreFormat } from "../data/score-format";
import { useReducedMotion } from "../design/motion";
import { useUI } from "../design/ui";
import { FadeImage } from "./fade-image";
import { RatingLadder } from "./rating-ladder";

type Props = { title: Candidate; value: number | null; manga?: boolean; onChange: (score: number) => void; renderActions?: (compare: () => void, place: () => void) => ReactNode };

export function SmartRate({ title, value, manga = false, onChange, renderActions }: Props) {
  const { library, libraryUserId } = useLibraryData();
  const { s } = useUI();
  const t = useStrings();
  const reduced = useReducedMotion();
  const format = useScoreFormat();
  const [draft, setDraft] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Answer[] | null>(null);
  const ladderBack = useRef<(() => void) | null>(null);
  const closed = draft == null;
  const tiers = useMemo(() => closed ? [] : ratingTiers(library, title, manga, format),
    [library, title, manga, format, closed]);
  if (!libraryUserId) return null;
  const close = () => { setDraft(null); setAnswers(null); };
  const launch = (compare: boolean) => {
    setDraft(snapScore(value, format) ?? scoreScale(format).initial);
    setAnswers(compare ? [] : null);
  };
  const link = (compare: boolean) => <Pressable accessibilityRole="button"
    onPress={() => launch(compare)}
    style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10 }}>
    <Text style={s.link}>{t(compare ? "Smart Rate" : "Rating placement")}</Text>
  </Pressable>;

  return <>
    {renderActions ? renderActions(() => launch(true), () => launch(false)) :
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center" }}>{link(true)}{link(false)}</View>}
    {draft != null && <Modal visible animationType={reduced ? "none" : "slide"} onRequestClose={() => ladderBack.current ? ladderBack.current() : close()}>
      <RatingSession title={title} tiers={tiers} draft={draft} answers={answers} setAnswers={setAnswers}
        onDraft={setDraft} onClose={close} onApply={() => { onChange(draft); close(); }}
        ladderBack={ladderBack} />
    </Modal>}
  </>;
}

type Session = {
  title: Candidate; tiers: Tier[]; draft: number; answers: Answer[] | null;
  setAnswers: (answers: Answer[] | null) => void; onDraft: (score: number) => void;
  onClose: () => void; onApply: () => void; ladderBack: RefObject<(() => void) | null>;
};

function RatingSession(props: Session) {
  const { title, tiers, answers, setAnswers, onDraft, onClose } = props;
  const { c, s } = useUI();
  const t = useStrings();
  const format = useScoreFormat();
  const result = answers && smartPlacement(tiers, title, answers, format);
  const review = (score: number) => { onDraft(score); setAnswers(null); };
  const action = (label: string, press: () => void) => <Pressable accessibilityRole="button" onPress={press}
    style={{ minHeight: 46, justifyContent: "center", alignItems: "center", paddingHorizontal: 12 }}>
    <Text style={s.link}>{label}</Text>
  </Pressable>;
  // A completed comparison opens the same adjustable ladder as manual placement.
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
    {answers && result ? <ScrollView contentContainerStyle={{ width: "100%", maxWidth: 560, alignSelf: "center", padding: 18, gap: 18 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={s.sectionTitle}>{t("Smart Rate")}</Text>
        {action(t("Cancel"), onClose)}
      </View>
      {result.kind === "compare" && <>
        <Text style={s.cardTitle}>{t("Which do you prefer?")}</Text>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {[title, result.pivot].map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title}
            onPress={() => setAnswers([...answers, { score: result.score, id: result.pivot.id, choice: item.id === title.id ? "higher" : "lower" }])}
            style={({ pressed }) => ({ flex: 1, gap: 8, padding: 10, borderRadius: 16, backgroundColor: c.surface, opacity: pressed ? 0.65 : 1 })}>
            <FadeImage source={item.cover ? { uri: item.cover } : undefined} contentFit="cover"
              style={{ width: "100%", aspectRatio: 0.7, borderRadius: 10, backgroundColor: c.background }} />
            <Text style={s.body}>{item.title}</Text>
            <Text style={s.small}>{item.id === title.id ? t("Now rating") : displayScore(result.score, format)}</Text>
          </Pressable>)}
        </View>
        <View style={{ flexDirection: "row", justifyContent: "center" }}>
          {action(t("Same rating"), () => setAnswers([...answers, { score: result.score, id: result.pivot.id, choice: "tie" }]))}
          {action(t("Skip"), () => setAnswers([...answers, { score: result.score, id: result.pivot.id, choice: "skip" }]))}
        </View>
      </>}
      {result.kind === "adjacent" && <>
        <Text style={s.cardTitle}>{title.title}</Text>
        <Text style={s.body}>{t("Your scale has no rating in between. Which feels closer?")}</Text>
        {[result.upper, result.lower].map(score => <View key={score} style={{ padding: 12, borderRadius: 14, backgroundColor: c.surface }}>
          <Text style={s.body}>{tiers.find(tier => tier.score === score)?.titles.find(item => answers.some(answer => answer.id === item.id && answer.choice !== "skip"))?.title}</Text>
          {action(displayScore(score, format), () => review(score))}
        </View>)}
      </>}
      {result.kind === "result" && <>
        <Text style={s.cardTitle}>{title.title}</Text>
        <Text style={[s.sectionTitle, { color: c.accent, fontSize: 36, lineHeight: 46 }]}>{displayScore(result.score, format)}</Text>
        {action(t("Review placement"), () => review(result.score))}
      </>}
      {result.kind === "empty" && <Text style={s.body}>{t("No more titles to compare. You can place this rating manually.")}</Text>}
      {!!answers.length && action(t("Undo"), () => setAnswers(answers.slice(0, -1)))}
      {action(t("Place manually"), () => setAnswers(null))}
    </ScrollView> : <RatingLadder {...props} />}
  </SafeAreaView>;
}
