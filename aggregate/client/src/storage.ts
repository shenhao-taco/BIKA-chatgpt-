import { createStore, get, set, del, values } from "idb-keyval";
import type { Comic, OfflineChapter, Progress, Settings } from "./types";
import { Capacitor } from "@capacitor/core";

const store = createStore("moko-reader", "library");
export const defaults: Settings = {
  base: Capacitor.isNativePlatform()
    ? "http://10.0.2.2:8787"
    : location.protocol === "file:"
      ? "http://127.0.0.1:8787"
      : "",
  mode: "demo",
  sources: ["jm", "bika", "nhentai"],
  dark: false,
  reader: "paged",
};
export function settings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem("moko-settings") || "{}");
    return {
      ...defaults,
      ...s,
      sources:
        Array.isArray(s.sources) &&
        s.sources.length &&
        s.sources.every((v: string) => ["jm", "bika", "nhentai"].includes(v))
          ? s.sources
          : defaults.sources,
    };
  } catch {
    return defaults;
  }
}
export const scope = (s: Settings) => `${s.base || "same-origin"}|${s.mode}`;
export const comicKey = (c: Comic) => `${c.source}:${c.id}`;
export const keyFor = (s: Settings, c: Comic) => `${scope(s)}|${comicKey(c)}`;
export const readLibrary = async <T>(kind: string, s: Settings): Promise<T[]> =>
  (await get<T[]>(`${kind}|${scope(s)}`, store)) || [];
export const writeLibrary = <T>(kind: string, s: Settings, value: T[]) =>
  set(`${kind}|${scope(s)}`, value, store);
export const saveProgress = async (s: Settings, p: Progress) => {
  const list = await readLibrary<Progress>("history", s);
  await writeLibrary(
    "history",
    s,
    [p, ...list.filter((x) => comicKey(x.comic) !== comicKey(p.comic))].slice(
      0,
      300,
    ),
  );
};
export const offlineKey = (s: Settings, c: Comic, chapter: string) =>
  `offline|${keyFor(s, c)}|${chapter}`;
export const offlineGet = (key: string) => get<OfflineChapter>(key, store);
export const offlinePut = (item: OfflineChapter) => set(item.key, item, store);
export const offlineDelete = (key: string) => del(key, store);
export const offlineList = async (s: Settings) =>
  (await values<unknown>(store)).filter(
    (x): x is OfflineChapter =>
      !!x &&
      typeof x === "object" &&
      "key" in x &&
      typeof x.key === "string" &&
      x.key.startsWith(`offline|${scope(s)}|`),
  );
