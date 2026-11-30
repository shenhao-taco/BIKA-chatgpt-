export type Source = "jm" | "bika" | "nhentai";
export type Mode = "demo" | "live";
export interface Comic {
  id: string;
  source: Source;
  title: string;
  author: string;
  cover: string;
  tags: string[];
  pages: number;
  description: string;
  demo: boolean;
}
export interface Chapter {
  id: string;
  title: string;
}
export interface Detail {
  comic: Comic;
  chapters: Chapter[];
}
export interface SourceResult {
  source: Source;
  items: Comic[];
  has_more: boolean;
  error: string | null;
}
export interface SearchResult {
  results: SourceResult[];
  page: number;
  mode: Mode;
}
export interface Settings {
  base: string;
  mode: Mode;
  sources: Source[];
  dark: boolean;
  reader: "paged" | "scroll";
}
export interface Progress {
  comic: Comic;
  chapter: Chapter;
  index: number;
  total: number;
  at: number;
}
export interface OfflineChapter {
  key: string;
  comic: Comic;
  chapter: Chapter;
  blobs: Blob[];
  at: number;
  bytes: number;
}
export const SOURCES: Record<
  Source,
  { name: string; letter: string; color: string; desc: string }
> = {
  jm: { name: "JM", letter: "J", color: "#b88742", desc: "JMComic SDK" },
  bika: {
    name: "哔咔",
    letter: "B",
    color: "#cb7e93",
    desc: "需要哔咔账号登录",
  },
  nhentai: {
    name: "nhentai",
    letter: "n",
    color: "#9b6f75",
    desc: "Gallery API",
  },
};
