import { useMemo } from "react";
import { FilterMenu } from "./app-ui";
import { useLanguages, useStrings } from "../data/languages";
import { translator, languageName } from "../data/translation";

const autonyms: Record<string, string> = { en: "English", es: "Español", "pt-BR": "Português (Brasil)", ja: "日本語", "zh-Hans": "简体中文" };

export function LanguagePicker({ value, label, onChange, codes = translator?.languages ?? [] }: {
  value: string; label: string; onChange: (code: string) => void; codes?: readonly string[];
}) {
  const { locale } = useLanguages();
  const t = useStrings();
  const sorted = useMemo(() => [...codes].sort((a, b) => languageName(a, locale).localeCompare(languageName(b, locale))), [codes, locale]);
  return <FilterMenu label={t(label)} value={value} values={sorted} onChange={onChange}
    display={code => code ? (label === "App language" && autonyms[code]) || languageName(code, locale) : t(label)} />;
}
