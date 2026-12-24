/**
 * The acts a tenant's letters rely on, and how to recognise them in a letter. The texts come from the Sejm's API
 * (lib/server/lawFetch.ts). Of the long acts only the articles that matter here are stored; Claude can add others.
 */
export interface LawEntry {
  key: LawKey;
  /** ELI id of the act itself; its consolidated texts are looked up when it is downloaded. */
  act: string;
  title: string;
  /** As cited: "art. 62 ustawy Prawo budowlane". */
  cite: string;
  alias: RegExp;
  /** Undefined: the whole act. */
  articles?: string[];
}

export type LawKey = "usm" | "ps" | "pb" | "odpady" | "kc" | "prd";

export const LAWS: LawEntry[] = [
  {
    key: "usm",
    act: "DU/2001/27",
    title: "Ustawa o spółdzielniach mieszkaniowych",
    cite: "ustawy o spółdzielniach mieszkaniowych",
    alias: /ustaw\w*\s+(?:z dnia [\d\w ]+ r\. )?o\s+spółdzielniach\s+mieszkaniowych|\bu\.?s\.?m\b/i,
  },
  {
    key: "ps",
    act: "DU/1982/210",
    title: "Prawo spółdzielcze",
    cite: "ustawy Prawo spółdzielcze",
    alias: /praw\w*\s+spółdzielcz\w*/i,
    articles: ["18", "19", "24", "32", "35", "36", "38", "39", "40", "41", "42", "44", "45", "46", "48", "91"],
  },
  {
    key: "pb",
    act: "DU/1994/414",
    title: "Prawo budowlane",
    cite: "ustawy Prawo budowlane",
    alias: /praw\w*\s+budowlan\w*|\bPB\b/i,
    articles: ["5", "61", "62", "62a", "63", "64", "66", "68", "70", "91a", "93"],
  },
  { key: "odpady", act: "DU/2013/21", title: "Ustawa o odpadach", cite: "ustawy o odpadach", alias: /ustaw\w*\s+(?:z dnia [\d\w ]+ r\. )?o\s+odpadach/i, articles: ["26", "26a"] },
  {
    key: "kc",
    act: "DU/1964/93",
    title: "Kodeks cywilny",
    cite: "Kodeksu cywilnego",
    alias: /kodeks\w*\s+cywiln\w*|\bk\.?\s?c\b/i,
    articles: ["5", "61", "98", "99", "103", "111", "112", "115", "117", "118", "144", "222", "354", "355", "361", "363", "415", "416", "471", "476", "481"],
  },
  { key: "prd", act: "DU/1997/602", title: "Prawo o ruchu drogowym", cite: "ustawy Prawo o ruchu drogowym", alias: /praw\w*\s+o\s+ruchu\s+drogowym/i, articles: ["50a"] },
];

export const lawByKey = (key: string) => LAWS.find((l) => l.key === key);
