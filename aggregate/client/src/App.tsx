import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Compass,
  Download,
  Globe2,
  Grid2X2,
  HardDrive,
  Layers3,
  LayoutList,
  LoaderCircle,
  Menu,
  Moon,
  Plug,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import type {
  Chapter,
  Comic,
  Detail,
  OfflineChapter,
  Progress,
  SearchResult,
  Settings,
  Source,
} from "./types";
import { SOURCES } from "./types";
import { api, asset, credentials, normalizeBase, saveCredentials } from "./api";
import {
  comicKey,
  offlineDelete,
  offlineGet,
  offlineKey,
  offlineList,
  offlinePut,
  readLibrary,
  saveProgress,
  scope,
  settings as loadSettings,
  writeLibrary,
} from "./storage";

type Tab =
  | "explore"
  | "library"
  | "history"
  | "offline"
  | "sources"
  | "settings";
const NAV = [
  { id: "explore", label: "发现", icon: Compass },
  { id: "library", label: "我的书架", icon: Bookmark },
  { id: "history", label: "阅读历史", icon: Clock3 },
  { id: "offline", label: "离线下载", icon: ArrowDownToLine },
] as const;
const TITLE: Record<Tab, string> = {
  explore: "发现好作品",
  library: "我的书架",
  history: "阅读历史",
  offline: "离线下载",
  sources: "来源管理",
  settings: "偏好设置",
};
const formatBytes = (bytes: number) =>
  bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;

function AssetImage({
  path,
  config,
  alt,
  className = "",
  blob,
  retryable = false,
}: {
  path?: string;
  config: Settings;
  alt: string;
  className?: string;
  blob?: Blob;
  retryable?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setFailed(false);
    setUrl("");
    if (!blob && !path) {
      setFailed(true);
      return;
    }
    (blob ? Promise.resolve(blob) : asset(config, path!, controller.signal))
      .then((data) => {
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(data);
          setUrl(objectUrl);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, blob, config.base, retry]);
  return (
    <div className={`asset ${className}`}>
      {url && !failed ? (
        <img src={url} alt={alt} onError={() => setFailed(true)} />
      ) : failed ? (
        <div className="asset-fallback">
          <BookOpen size={30} />
          <span>{alt}</span>
          {path && retryable && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setRetry((v) => v + 1);
              }}
              aria-label={`重新加载 ${alt}`}
            >
              重新加载
            </button>
          )}
        </div>
      ) : (
        <div className="shimmer" aria-label="图片加载中" />
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: Source }) {
  return (
    <span className={`source-badge source-${source}`}>
      {SOURCES[source].name}
    </span>
  );
}
function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div>{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export default function App() {
  const [config, setConfig] = useState<Settings>(loadSettings);
  const [tab, setTab] = useState<Tab>("explore");
  const [mobileNav, setMobileNav] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"latest" | "popular">("latest");
  const [sourceFilter, setSourceFilter] = useState<Source | "all">("all");
  const [listView, setListView] = useState(false);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [favorites, setFavorites] = useState<Comic[]>([]);
  const [history, setHistory] = useState<Progress[]>([]);
  const [offline, setOffline] = useState<OfflineChapter[]>([]);
  const [selected, setSelected] = useState<Comic | null>(null);
  const [reader, setReader] = useState<{
    comic: Comic;
    chapter: Chapter;
  } | null>(null);
  const [toast, setToast] = useState("");
  const [download, setDownload] = useState<{
    title: string;
    done: number;
    total: number;
  } | null>(null);
  const downloadAbort = useRef<AbortController | null>(null);
  const favoriteQueue = useRef(Promise.resolve());
  const activeScope = scope(config);
  const selectedSources = config.sources
    .filter((s) => sourceFilter === "all" || s === sourceFilter)
    .join(",");
  const notify = (message: string) => setToast(message);
  useEffect(
    () => () => {
      downloadAbort.current?.abort();
    },
    [activeScope],
  );

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = NativeApp.addListener("backButton", () => {
      if (reader)
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
      else if (selected) setSelected(null);
      else if (mobileNav) setMobileNav(false);
      else if (tab !== "explore") setTab("explore");
      else void NativeApp.exitApp();
    });
    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, [reader, selected, tab, mobileNav]);

  useEffect(() => {
    document.documentElement.dataset.theme = config.dark ? "dark" : "light";
    localStorage.setItem("moko-settings", JSON.stringify(config));
  }, [config]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let active = true;
    Promise.all([
      readLibrary<Comic>("favorites", config),
      readLibrary<Progress>("history", config),
      offlineList(config),
    ])
      .then(([f, h, o]) => {
        if (active) {
          setFavorites(f);
          setHistory(h);
          setOffline(o);
        }
      })
      .catch(() => notify("无法读取本地书架，请检查浏览器存储权限"));
    return () => {
      active = false;
    };
  }, [activeScope, reader]);
  useEffect(() => {
    if (tab !== "explore") return;
    if (!selectedSources) {
      setResult(null);
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setError("");
    setResult(null);
    api<SearchResult>(
      config,
      `/api/search?${new URLSearchParams({ q: query, sources: selectedSources, page: String(page), sort, mode: config.mode })}`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e.message === "Failed to fetch"
              ? "无法连接网关，请在来源管理中检查地址并重试。"
              : e.message,
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [tab, query, selectedSources, page, sort, activeScope, refresh]);

  const navigate = (id: Tab) => {
    setTab(id);
    setMobileNav(false);
  };
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    setQuery(queryInput.trim());
    setPage(1);
    setTab("explore");
    setRefresh((v) => v + 1);
  };
  const toggleFavorite = async (comic: Comic) => {
    favoriteQueue.current = favoriteQueue.current
      .then(async () => {
        const current = await readLibrary<Comic>("favorites", config);
        const exists = current.some((c) => comicKey(c) === comicKey(comic));
        const next = exists
          ? current.filter((c) => comicKey(c) !== comicKey(comic))
          : [comic, ...current];
        await writeLibrary("favorites", config, next);
        setFavorites(next);
        notify(exists ? "已从书架移除" : "已加入我的书架");
      })
      .catch(() => notify("收藏保存失败，请检查存储空间"));
    await favoriteQueue.current;
  };
  const openReader = (comic: Comic, chapter: Chapter) => {
    setSelected(null);
    setReader({ comic, chapter });
  };
  const startDownload = async (comic: Comic, chapter: Chapter) => {
    if (downloadAbort.current) {
      notify("请等待当前章节下载完成");
      return;
    }
    const controller = new AbortController();
    downloadAbort.current = controller;
    const configSnapshot = { ...config };
    setDownload({
      title: `${comic.title} · ${chapter.title}`,
      done: 0,
      total: 0,
    });
    try {
      const { pages } = await api<{ pages: string[] }>(
        configSnapshot,
        `/api/comics/${comic.source}/${comic.id}/chapters/${chapter.id}?mode=${configSnapshot.mode}`,
        { signal: controller.signal },
      );
      if (!pages.length || pages.length > 2000)
        throw new Error("章节页数不支持离线保存");
      const blobs: Blob[] = new Array(pages.length);
      let next = 0,
        done = 0;
      setDownload({
        title: `${comic.title} · ${chapter.title}`,
        done: 0,
        total: pages.length,
      });
      await Promise.all(
        Array.from({ length: Math.min(3, pages.length) }, async () => {
          while (next < pages.length) {
            const index = next++;
            blobs[index] = await asset(
              configSnapshot,
              pages[index],
              controller.signal,
            );
            done++;
            setDownload({
              title: `${comic.title} · ${chapter.title}`,
              done,
              total: pages.length,
            });
          }
        }),
      );
      controller.signal.throwIfAborted();
      await offlinePut({
        key: offlineKey(configSnapshot, comic, chapter.id),
        comic,
        chapter,
        blobs,
        bytes: blobs.reduce((n, b) => n + b.size, 0),
        at: Date.now(),
      });
      setOffline(await offlineList(configSnapshot));
      notify("章节已保存，可以离线阅读");
    } catch (e) {
      const cancelled = controller.signal.aborted;
      controller.abort();
      notify(
        cancelled
          ? "已取消下载"
          : e instanceof DOMException && e.name === "QuotaExceededError"
            ? "存储空间不足，请清理离线章节后重试"
            : e instanceof Error
              ? e.message
              : "下载失败，请重试",
      );
    } finally {
      downloadAbort.current = null;
      setDownload(null);
    }
  };

  const cards = result?.results.flatMap((r) => r.items) || [];
  // Interleave sources so a large result page does not bury another source.
  const interleaved = result
    ? Array.from(
        { length: Math.max(0, ...result.results.map((r) => r.items.length)) },
        (_, i) =>
          result.results.flatMap((r) => (r.items[i] ? [r.items[i]] : [])),
      ).flat()
    : [];
  const hasMore = result?.results.some((r) => r.has_more);
  const renderCards = (items: Comic[]) => (
    <div className={`book-grid ${listView ? "list-view" : ""}`}>
      {items.map((comic) => (
        <article className="book-card" key={comicKey(comic)}>
          <button
            className="book-open"
            onClick={() => setSelected(comic)}
            aria-label={`查看 ${comic.title}`}
          >
            <div className="book-cover">
              <AssetImage
                path={comic.cover}
                config={config}
                alt={comic.title}
              />
              <SourceBadge source={comic.source} />
              {comic.demo && <span className="demo-cover">演示</span>}
              <span className="cover-action">
                <BookOpen size={18} /> 查看作品
              </span>
            </div>
            <div className="book-copy">
              <h3>{comic.title}</h3>
              <p>{comic.author}</p>
              <div className="book-tags">
                {comic.tags.slice(0, 2).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
                {comic.pages > 0 && <span>{comic.pages} 页</span>}
              </div>
            </div>
          </button>
          <button
            className={`favorite-action ${favorites.some((c) => comicKey(c) === comicKey(comic)) ? "is-favorite" : ""}`}
            aria-label={`${favorites.some((c) => comicKey(c) === comicKey(comic)) ? "取消收藏" : "收藏"} ${comic.title}`}
            onClick={() => void toggleFavorite(comic)}
          >
            <Bookmark size={17} />
          </button>
        </article>
      ))}
    </div>
  );

  if (reader)
    return (
      <>
        <Reader
          key={`${activeScope}|${comicKey(reader.comic)}|${reader.chapter.id}`}
          config={config}
          comic={reader.comic}
          chapter={reader.chapter}
          history={history}
          onClose={() => setReader(null)}
          onConfig={setConfig}
          notify={notify}
        />
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </>
    );

  return (
    <div className="app-shell">
      {mobileNav && (
        <button
          className="sidebar-scrim"
          aria-label="关闭导航"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside className={`sidebar ${mobileNav ? "is-open" : ""}`}>
        <button
          className="brand"
          onClick={() => navigate("explore")}
          aria-label="墨合首页"
        >
          <span className="brand-icon">
            <BookOpen size={26} strokeWidth={1.6} />
          </span>
          <span>
            墨合<small>MOKO READER</small>
          </span>
        </button>
        <div className="sidebar-caption">你的阅读空间</div>
        <nav aria-label="主要导航">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${tab === item.id ? "active" : ""}`}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "library" && favorites.length > 0 && (
                <small>{favorites.length}</small>
              )}
              {item.id === "offline" && offline.length > 0 && (
                <small>{offline.length}</small>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="sidebar-caption source-caption">
          漫画来源{" "}
          <button aria-label="管理来源" onClick={() => navigate("sources")}>
            <Settings2 size={14} />
          </button>
        </div>
        <div className="source-nav">
          {(Object.keys(SOURCES) as Source[]).map((source) => (
            <button
              key={source}
              className={
                sourceFilter === source && tab === "explore" ? "selected" : ""
              }
              onClick={() => {
                setSourceFilter(source);
                setPage(1);
                navigate("explore");
              }}
            >
              <span className={`source-letter source-${source}`}>
                {SOURCES[source].letter}
              </span>
              <span>{SOURCES[source].name}</span>
              <i className={config.sources.includes(source) ? "enabled" : ""} />
            </button>
          ))}
        </div>
        <button className="manage-link" onClick={() => navigate("sources")}>
          <Plug size={15} /> 管理我的来源 <ChevronRight size={14} />
        </button>
        <div className="sidebar-bottom">
          <div className="local-note">
            <ShieldCheck size={18} />
            <div>
              属于你的阅读记录<small>书架与进度保存在本机</small>
            </div>
          </div>
          <button
            className={`nav-item ${tab === "settings" ? "active" : ""}`}
            onClick={() => navigate("settings")}
          >
            <Settings2 size={18} />
            偏好设置
          </button>
          <div className="version">
            MOKO <span>v0.1.0 · 早期预览</span>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-location">
            <button
              className="icon-button mobile-menu"
              aria-label="展开导航"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={21} />
            </button>
            <span>阅读空间</span>
            <ChevronRight size={14} />
            <strong>{TITLE[tab]}</strong>
          </div>
          <div className="topbar-actions">
            <span className={`mode-pill ${config.mode}`}>
              <i />
              {config.mode === "demo" ? "演示模式" : "真实来源"}
            </span>
            <button
              className="icon-button"
              aria-label={config.dark ? "切换浅色模式" : "切换深色模式"}
              onClick={() => setConfig({ ...config, dark: !config.dark })}
            >
              {config.dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button
              className="avatar"
              onClick={() => navigate("settings")}
              aria-label="打开偏好设置"
            >
              墨
            </button>
          </div>
        </header>
        <main>
          {tab === "explore" && (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <span /> 一个书架，无限故事
                  </span>
                  <h1>
                    让阅读，
                    <br className="mobile-break" />
                    回归一处<span>。</span>
                  </h1>
                  <p>
                    喜欢的作品，熟悉的来源。
                    <br />
                    在墨合，翻开属于你的下一页。
                  </p>
                  <div className="hero-meta">
                    <Layers3 size={15} />
                    <span>三大来源聚合</span>
                    <i />
                    <span>跨设备，随心读</span>
                  </div>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <span className="art-orbit orbit-one" />
                  <span className="art-orbit orbit-two" />
                  <span className="art-star">✳</span>
                  <div className="art-book book-back">
                    <span>
                      THE QUIET
                      <br />
                      HOURS
                    </span>
                    <i />
                  </div>
                  <div className="art-book book-front">
                    <span>
                      山海
                      <br />
                      之间
                    </span>
                    <i />
                    <small>LET THE STORY BEGIN</small>
                  </div>
                  <span className="art-label">
                    好故事，值得相遇。
                    <ArrowRight size={16} />
                  </span>
                </div>
              </section>
              <div className="search-area">
                <form className="search-box" onSubmit={submitSearch}>
                  <Search size={20} />
                  <input
                    aria-label="搜索作品"
                    placeholder="搜索作品、作者或标签，发现你的下一本…"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                  />
                  {queryInput && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="清空搜索"
                      onClick={() => {
                        setQueryInput("");
                        setQuery("");
                        setPage(1);
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                  <span className="search-scope">全部已启用来源</span>
                  <button type="submit" className="primary-button">
                    搜索
                    <ArrowRight size={15} />
                  </button>
                </form>
                <span className="search-note">
                  {config.mode === "demo"
                    ? "当前展示原创演示作品，可在来源管理切换真实来源"
                    : "聚合检索已启用的来源，结果按来源交错排列"}
                </span>
              </div>
              <div className="section-heading">
                <div>
                  <h2>
                    {query ? `“${query}” 的搜索结果` : "探索你的下一本"}
                    <span>每一次翻页，都有新的发现</span>
                  </h2>
                </div>
                <div className="view-switch">
                  <button
                    aria-label="网格视图"
                    className={!listView ? "active" : ""}
                    onClick={() => setListView(false)}
                  >
                    <Grid2X2 size={17} />
                  </button>
                  <button
                    aria-label="列表视图"
                    className={listView ? "active" : ""}
                    onClick={() => setListView(true)}
                  >
                    <LayoutList size={18} />
                  </button>
                </div>
              </div>
              <div className="filters">
                <div className="source-filters">
                  <button
                    className={sourceFilter === "all" ? "active" : ""}
                    onClick={() => {
                      setSourceFilter("all");
                      setPage(1);
                    }}
                  >
                    <Layers3 size={15} />
                    全部来源
                  </button>
                  {(Object.keys(SOURCES) as Source[]).map((s) => (
                    <button
                      key={s}
                      className={sourceFilter === s ? "active" : ""}
                      onClick={() => {
                        setSourceFilter(s);
                        setPage(1);
                      }}
                    >
                      <i style={{ background: SOURCES[s].color }} />
                      {SOURCES[s].name}
                    </button>
                  ))}
                </div>
                <label className="sort-select">
                  <select
                    aria-label="排序方式"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as typeof sort);
                      setPage(1);
                    }}
                  >
                    <option value="latest">最近更新</option>
                    <option value="popular">热门优先</option>
                  </select>
                  <ChevronDown size={14} />
                </label>
              </div>
              {result?.results.some((r) => r.error) && (
                <div className="source-errors" role="status">
                  {result.results
                    .filter((r) => r.error)
                    .map((r) => (
                      <div key={r.source}>
                        <SourceBadge source={r.source} />
                        <span>{r.error}</span>
                      </div>
                    ))}
                  <button
                    className="text-button"
                    onClick={() => navigate("sources")}
                  >
                    检查来源 <ArrowRight size={14} />
                  </button>
                </div>
              )}
              {busy ? (
                <div className="book-grid skeleton-grid">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="skeleton-card">
                      <div className="shimmer" />
                      <span />
                      <span />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <Empty
                  icon={<WifiOff />}
                  title="暂时无法连接"
                  text={error}
                  action={
                    <button
                      className="secondary-button"
                      onClick={() => setRefresh((v) => v + 1)}
                    >
                      <RefreshCw size={16} />
                      重新连接
                    </button>
                  }
                />
              ) : !selectedSources ? (
                <Empty
                  icon={<Plug />}
                  title="这个来源尚未启用"
                  text="在来源管理中启用后，即可参与搜索。"
                  action={
                    <button
                      className="primary-button"
                      onClick={() => navigate("sources")}
                    >
                      管理来源
                    </button>
                  }
                />
              ) : !cards.length ? (
                <Empty
                  icon={<Search />}
                  title="暂时没有找到作品"
                  text={
                    result?.results.some((r) => r.error)
                      ? "部分来源无法访问，检查来源后可以再次搜索。"
                      : "试试其他关键词，或切换一个来源。"
                  }
                />
              ) : (
                renderCards(interleaved)
              )}
              {!busy && !error && result && (
                <div className="pagination">
                  <span>
                    第 {page} 页 · 本页 {cards.length} 部作品
                  </span>
                  <div>
                    <button
                      className="icon-button"
                      disabled={page === 1}
                      aria-label="上一页"
                      onClick={() => setPage((p) => p - 1)}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <span>{page}</span>
                    <button
                      className="icon-button"
                      disabled={!hasMore}
                      aria-label="下一页"
                      onClick={() => setPage((p) => p + 1)}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {tab === "library" && (
            <>
              <PageHeading
                title="把喜欢，留在这里。"
                subtitle={`${favorites.length} 部作品 · 本机书架`}
              />
              {favorites.length ? (
                renderCards(favorites)
              ) : (
                <Empty
                  icon={<Bookmark />}
                  title="书架在等你的第一本"
                  text="点击作品上的收藏按钮，就能把喜欢的故事留在这里。"
                  action={
                    <button
                      className="primary-button"
                      onClick={() => navigate("explore")}
                    >
                      去发现好作品 <ArrowRight size={16} />
                    </button>
                  }
                />
              )}
            </>
          )}
          {tab === "history" && (
            <>
              <PageHeading
                title="接着上次的故事。"
                subtitle="阅读进度自动保存在本机"
              />
              {history.length ? (
                <div className="history-list">
                  {history.map((p) => (
                    <article key={comicKey(p.comic)}>
                      <AssetImage
                        config={config}
                        path={p.comic.cover}
                        alt={p.comic.title}
                      />
                      <div>
                        <SourceBadge source={p.comic.source} />
                        <h3>{p.comic.title}</h3>
                        <p>
                          {p.chapter.title} · 第 {p.index + 1} / {p.total} 页
                        </p>
                        <div className="progress-track">
                          <i
                            style={{
                              width: `${((p.index + 1) / p.total) * 100}%`,
                            }}
                          />
                        </div>
                        <small>{new Date(p.at).toLocaleString("zh-CN")}</small>
                      </div>
                      <button
                        className="primary-button"
                        onClick={() => openReader(p.comic, p.chapter)}
                      >
                        继续阅读 <ArrowRight size={16} />
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <Empty
                  icon={<Clock3 />}
                  title="还没有阅读记录"
                  text="翻开一本作品，你的阅读足迹就会出现在这里。"
                />
              )}
            </>
          )}
          {tab === "offline" && (
            <>
              <PageHeading
                title="故事，也可以离线。"
                subtitle={`${offline.length} 个章节 · 共 ${formatBytes(offline.reduce((n, c) => n + c.bytes, 0))} · 存储在本机`}
              />
              {offline.length ? (
                <div className="offline-list">
                  {offline.map((item) => (
                    <article key={item.key}>
                      <span className="offline-symbol">
                        <BookOpen size={25} />
                      </span>
                      <div>
                        <h3>{item.comic.title}</h3>
                        <p>
                          {item.chapter.title} · {item.blobs.length} 页 ·{" "}
                          {formatBytes(item.bytes)}
                        </p>
                        <SourceBadge source={item.comic.source} />
                      </div>
                      <button
                        className="secondary-button"
                        onClick={() => openReader(item.comic, item.chapter)}
                      >
                        阅读
                      </button>
                      <button
                        className="icon-button delete-button"
                        aria-label={`删除离线章节 ${item.comic.title} ${item.chapter.title}`}
                        onClick={() => {
                          void offlineDelete(item.key)
                            .then(() => offlineList(config))
                            .then(setOffline)
                            .catch(() => notify("删除失败，请重试"));
                        }}
                      >
                        <Trash2 size={18} />
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <Empty
                  icon={<HardDrive />}
                  title="把下一章装进行囊"
                  text="在作品详情中选择章节下载，断网时也能从这里打开阅读。"
                />
              )}
              <p className="storage-footnote">
                浏览器或系统清理应用数据会移除本地内容。当前版本不提供设备间同步。
              </p>
            </>
          )}
          {(tab === "sources" || tab === "settings") && (
            <SettingsPanel
              key={activeScope}
              config={config}
              onSave={(next) => {
                setConfig(next);
                setPage(1);
                setSourceFilter("all");
                setRefresh((v) => v + 1);
              }}
              notify={notify}
              showPreferences={tab === "settings"}
            />
          )}
          <footer>
            <span>
              <BookOpen size={14} /> 墨合 · 让阅读回归一处
            </span>
            <span>
              {config.mode === "demo" ? "原创演示内容" : "内容由所选来源提供"}
              <i />
              为阅读留一点安静
            </span>
          </footer>
        </main>
      </div>
      <nav className="bottom-nav" aria-label="移动导航">
        {NAV.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => navigate(item.id)}
          >
            <item.icon size={21} />
            <span>{item.label}</span>
          </button>
        ))}
        <button
          className={tab === "sources" || tab === "settings" ? "active" : ""}
          onClick={() => navigate("sources")}
        >
          <Settings2 size={21} />
          <span>设置</span>
        </button>
      </nav>
      {selected && (
        <DetailModal
          key={comicKey(selected)}
          comic={selected}
          config={config}
          favorites={favorites}
          history={history}
          offline={offline}
          onClose={() => setSelected(null)}
          onFavorite={toggleFavorite}
          onRead={openReader}
          onDownload={startDownload}
        />
      )}
      {download && (
        <div className="download-toast" role="status">
          <Download size={20} />
          <div>
            <strong>{download.title}</strong>
            <span>
              {download.total
                ? `${download.done} / ${download.total} 页`
                : "正在获取章节…"}
            </span>
            <div className="progress-track">
              <i
                style={{
                  width: `${download.total ? (download.done / download.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
          <button
            className="icon-button"
            aria-label="取消下载"
            onClick={() => downloadAbort.current?.abort()}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}
    </div>
  );
}

function PageHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="page-heading">
      <span className="eyebrow">MY READING SPACE</span>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function DetailModal({
  comic,
  config,
  favorites,
  history,
  offline,
  onClose,
  onFavorite,
  onRead,
  onDownload,
}: {
  comic: Comic;
  config: Settings;
  favorites: Comic[];
  history: Progress[];
  offline: OfflineChapter[];
  onClose: () => void;
  onFavorite: (c: Comic) => Promise<void>;
  onRead: (c: Comic, ch: Chapter) => void;
  onDownload: (c: Comic, ch: Chapter) => Promise<void>;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const closeButton = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    closeButton.current?.focus();
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const els = modalRef.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input, select",
        );
        if (!els?.length) return;
        if (e.shiftKey && document.activeElement === els[0]) {
          e.preventDefault();
          els[els.length - 1].focus();
        } else if (
          !e.shiftKey &&
          document.activeElement === els[els.length - 1]
        ) {
          e.preventDefault();
          els[0].focus();
        }
      }
    };
    document.addEventListener("keydown", handle);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handle);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<Detail>(
      config,
      `/api/comics/${comic.source}/${comic.id}?mode=${config.mode}`,
      { signal: controller.signal },
    )
      .then(setDetail)
      .catch((e) => {
        if (controller.signal.aborted) return;
        const saved = offline.filter(
          (o) => comicKey(o.comic) === comicKey(comic),
        );
        if (saved.length)
          setDetail({ comic, chapters: saved.map((o) => o.chapter) });
        setError(saved.length ? "当前离线，仅显示已下载章节。" : e.message);
      });
    return () => controller.abort();
  }, [retry]);
  const book = detail?.comic || comic;
  const progress = history.find((p) => comicKey(p.comic) === comicKey(comic));
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={modalRef}
        className="detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeButton}
          className="icon-button modal-close"
          aria-label="关闭详情"
          onClick={onClose}
        >
          <X size={21} />
        </button>
        <div className="detail-intro">
          <AssetImage config={config} path={book.cover} alt={book.title} />
          <div>
            <div className="detail-badges">
              <SourceBadge source={book.source} />
              {book.demo && <span className="muted-badge">演示作品</span>}
            </div>
            <h2 id="detail-title">{book.title}</h2>
            <p>
              {book.author} · {book.pages || "未知"} 页
            </p>
            <div className="tag-cloud">
              {book.tags.slice(0, 15).map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <button
              className="secondary-button"
              onClick={() => void onFavorite(book)}
            >
              <Bookmark size={16} />
              {favorites.some((f) => comicKey(f) === comicKey(book))
                ? "已加入书架"
                : "加入书架"}
            </button>
          </div>
        </div>
        <p className="description">
          {book.description || "这个故事，等待你亲自翻开。"}
        </p>
        {progress && (
          <button
            className="continue-banner"
            onClick={() => onRead(book, progress.chapter)}
          >
            <Clock3 size={19} />
            <span>
              继续上次阅读
              <small>
                {progress.chapter.title} · 第 {progress.index + 1} 页
              </small>
            </span>
            <ArrowRight size={19} />
          </button>
        )}
        <div className="section-heading">
          <h3>章节目录</h3>
          <span>{detail?.chapters.length ?? "…"} 个章节</span>
        </div>
        {error && (
          <div className="inline-error" role="alert">
            {error}
            <button
              className="text-button"
              onClick={() => setRetry((v) => v + 1)}
            >
              重试
            </button>
          </div>
        )}
        {!detail && !error && (
          <div className="loading-line">
            <LoaderCircle className="spin" size={20} />
            正在获取作品详情…
          </div>
        )}
        <div className="chapter-list">
          {detail?.chapters.map((ch) => {
            const saved = offline.some(
              (o) =>
                comicKey(o.comic) === comicKey(book) && o.chapter.id === ch.id,
            );
            return (
              <div key={ch.id}>
                <button onClick={() => onRead(book, ch)}>
                  <BookOpen size={17} />
                  <span>{ch.title}</span>
                  <ChevronRight size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label={`下载 ${ch.title}`}
                  onClick={() => void onDownload(book, ch)}
                >
                  {saved ? <Check size={18} /> : <ArrowDownToLine size={18} />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SettingsPanel({
  config,
  onSave,
  notify,
  showPreferences,
}: {
  config: Settings;
  onSave: (s: Settings) => void;
  notify: (message: string) => void;
  showPreferences: boolean;
}) {
  const [draft, setDraft] = useState(config);
  const [gatewayToken, setGatewayToken] = useState(
    credentials(config.base).gateway || "",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [signedIn, setSignedIn] = useState(!!credentials(config.base).bika);
  const save = (e: FormEvent) => {
    e.preventDefault();
    try {
      const base = normalizeBase(draft.base);
      if (!draft.sources.length) throw new Error("请至少启用一个来源");
      saveCredentials(base, { ...credentials(base), gateway: gatewayToken });
      onSave({ ...draft, base });
      notify("设置已保存");
    } catch (e) {
      notify(e instanceof Error ? e.message : "保存失败");
    }
  };
  const login = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    try {
      const response = await api<{ token: string }>(config, "/api/bika/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      saveCredentials(config.base, {
        ...credentials(config.base),
        bika: response.token,
      });
      setSignedIn(true);
      setPassword("");
      notify("哔咔登录成功");
    } catch (e) {
      notify(e instanceof Error ? e.message : "登录失败");
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <PageHeading
        title={
          showPreferences ? "读得舒服，才是刚好。" : "喜欢的来源，都在一起。"
        }
        subtitle="Android · Windows · 网页，共用一套阅读体验"
      />
      <form className="settings-card" onSubmit={save}>
        <div className="card-heading">
          <span className="settings-icon">
            <Globe2 size={21} />
          </span>
          <div>
            <h2>连接与来源</h2>
            <p>三端通过同一网关访问来源；收藏与进度各自保存在本机。</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            网关地址
            <input
              type="url"
              value={draft.base}
              onChange={(e) => {
                setDraft({ ...draft, base: e.target.value });
                setGatewayToken("");
              }}
              placeholder="留空使用当前网站的网关"
            />
            <small>
              Android 请填写可访问的 HTTPS 网关；Windows 默认连接本机 8787
              端口。
            </small>
          </label>
          <label>
            网关访问密钥
            <input
              type="password"
              value={gatewayToken}
              onChange={(e) => setGatewayToken(e.target.value)}
              autoComplete="off"
              placeholder="网关未设置访问密钥时可留空"
            />
            <small>密钥与哔咔登录令牌仅保留在当前会话中。</small>
          </label>
        </div>
        <fieldset className="mode-field">
          <legend>内容模式</legend>
          <label className={draft.mode === "demo" ? "checked" : ""}>
            <input
              type="radio"
              name="mode"
              checked={draft.mode === "demo"}
              onChange={() => setDraft({ ...draft, mode: "demo" })}
            />
            <span>
              <strong>演示模式</strong>
              <small>原创示例，体验完整阅读流程</small>
            </span>
          </label>
          <label className={draft.mode === "live" ? "checked" : ""}>
            <input
              type="radio"
              name="mode"
              checked={draft.mode === "live"}
              onChange={() => setDraft({ ...draft, mode: "live" })}
            />
            <span>
              <strong>真实来源</strong>
              <small>使用来源接口，需要可用网络与账号</small>
            </span>
          </label>
        </fieldset>
        <div className="settings-sources">
          {(Object.keys(SOURCES) as Source[]).map((source) => (
            <label key={source}>
              <span className={`source-letter source-${source}`}>
                {SOURCES[source].letter}
              </span>
              <span>
                <strong>{SOURCES[source].name}</strong>
                <small>{SOURCES[source].desc}</small>
              </span>
              <input
                type="checkbox"
                aria-label={`启用 ${SOURCES[source].name}`}
                checked={draft.sources.includes(source)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sources: e.target.checked
                      ? [...draft.sources, source]
                      : draft.sources.filter((s) => s !== source),
                  })
                }
              />
            </label>
          ))}
        </div>
        {showPreferences && (
          <div className="preferences">
            <label>
              深色模式
              <input
                type="checkbox"
                checked={draft.dark}
                onChange={(e) => setDraft({ ...draft, dark: e.target.checked })}
              />
            </label>
            <label>
              默认阅读方式
              <select
                value={draft.reader}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    reader: e.target.value as Settings["reader"],
                  })
                }
              >
                <option value="paged">单页翻页</option>
                <option value="scroll">连续滚动</option>
              </select>
            </label>
          </div>
        )}
        <div className="settings-actions">
          <button type="submit" className="primary-button">
            保存设置 <Check size={16} />
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              try {
                const base = normalizeBase(draft.base);
                const s = { ...draft, base };
                const response = await fetch(`${base}/health`, {
                  signal: AbortSignal.timeout(10000),
                });
                const data = await response.json();
                if (!response.ok || data.status !== "ok" || !data.version)
                  throw new Error();
                await api(s, `/api/search?sources=jm&mode=demo`, {
                  headers: gatewayToken
                    ? { Authorization: `Bearer ${gatewayToken}` }
                    : {},
                });
                notify("网关连接正常，访问密钥有效");
              } catch {
                notify("连接失败，请检查网关地址、密钥和网络");
              } finally {
                setTesting(false);
              }
            }}
          >
            {testing ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <RefreshCw size={16} />
            )}
            测试连接
          </button>
        </div>
      </form>
      <form className="settings-card" onSubmit={login}>
        <div className="card-heading">
          <span className="settings-icon rose">
            <Plug size={21} />
          </span>
          <div>
            <h2>
              哔咔账号{" "}
              <span className="muted-badge">
                {signedIn ? "当前会话已登录" : "尚未登录"}
              </span>
            </h2>
            <p>先保存网关设置，再登录。密码只用于本次请求，不会保存。</p>
          </div>
        </div>
        {signedIn ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              const auth = credentials(config.base);
              delete auth.bika;
              saveCredentials(config.base, auth);
              setSignedIn(false);
              notify("已退出哔咔登录");
            }}
          >
            退出登录
          </button>
        ) : (
          <>
            <div className="form-grid">
              <label>
                邮箱
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                密码
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            </div>
            <button className="secondary-button" disabled={pending}>
              {pending && <LoaderCircle className="spin" size={16} />}登录哔咔
            </button>
          </>
        )}
      </form>
      <div className="info-note">
        <CircleHelp size={18} />
        <p>
          真实来源的可用性取决于来源接口与网络。网关会显示实际错误，不会用演示数据替代失败结果。当前版本的离线内容保存在设备内，不提供云端同步。
        </p>
      </div>
    </>
  );
}

function Reader({
  config,
  comic,
  chapter,
  history,
  onClose,
  onConfig,
  notify,
}: {
  config: Settings;
  comic: Comic;
  chapter: Chapter;
  history: Progress[];
  onClose: () => void;
  onConfig: (s: Settings) => void;
  notify: (s: string) => void;
}) {
  const previous = history.find(
    (p) => comicKey(p.comic) === comicKey(comic) && p.chapter.id === chapter.id,
  );
  const [pages, setPages] = useState<(string | Blob)[]>([]);
  const [index, setIndex] = useState(previous?.index || 0);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [retry, setRetry] = useState(0);
  const readingArea = useRef<HTMLDivElement>(null);
  const latestProgress = useRef<Progress | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const persist = () => {
    const p = latestProgress.current;
    if (p)
      saveQueue.current = saveQueue.current
        .then(() => saveProgress(config, p))
        .catch(() => notify("阅读进度保存失败"));
    return saveQueue.current;
  };
  const closeReader = () => {
    void persist().then(onClose);
  };
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setLoaded(false);
    offlineGet(offlineKey(config, comic, chapter.id))
      .then(async (saved) => {
        if (saved) {
          if (!controller.signal.aborted) {
            setPages(saved.blobs);
            setIsOffline(true);
            setIndex((i) => Math.min(i, saved.blobs.length - 1));
          }
          return;
        }
        const data = await api<{ pages: string[] }>(
          config,
          `/api/comics/${comic.source}/${comic.id}/chapters/${chapter.id}?mode=${config.mode}`,
          { signal: controller.signal },
        );
        if (!data.pages.length) throw new Error("这个章节暂时没有可阅读的页面");
        if (!controller.signal.aborted) {
          setPages(data.pages);
          setIndex((i) => Math.min(i, data.pages.length - 1));
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [retry]);
  useEffect(() => {
    if (!pages.length) return;
    latestProgress.current = {
      comic,
      chapter,
      index,
      total: pages.length,
      at: Date.now(),
    };
    const timer = setTimeout(persist, 250);
    return () => clearTimeout(timer);
  }, [index, pages]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches("input, select"))
        return;
      if (e.key === "Escape") closeReader();
      if (e.key === "ArrowRight")
        setIndex((i) => Math.min(i + 1, Math.max(0, pages.length - 1)));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    const hide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hide);
      persist();
    };
  }, [pages.length]);
  useEffect(() => {
    if (config.reader !== "scroll" || !pages.length) return;
    const elements =
      readingArea.current?.querySelectorAll<HTMLElement>("[data-page]");
    // Restore before observing, otherwise the first visible page can overwrite the saved position.
    elements?.[index]?.scrollIntoView({ block: "start" });
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible)
          setIndex(Number((visible.target as HTMLElement).dataset.page));
      },
      { threshold: [0.25, 0.5, 0.75] },
    );
    elements?.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [config.reader, pages]);
  const move = (next: number) => {
    setIndex(next);
    if (config.reader === "scroll")
      readingArea.current
        ?.querySelector<HTMLElement>(`[data-page="${next}"]`)
        ?.scrollIntoView({ behavior: "smooth" });
  };
  return (
    <div className="reader">
      <header className="reader-toolbar">
        <button
          className="icon-button"
          aria-label="退出阅读"
          onClick={closeReader}
        >
          <ArrowLeft size={22} />
        </button>
        <div>
          <strong>{comic.title}</strong>
          <span>
            {chapter.title}
            {isOffline ? " · 离线阅读" : ""}
          </span>
        </div>
        <label>
          <select
            aria-label="阅读方式"
            value={config.reader}
            onChange={(e) =>
              onConfig({
                ...config,
                reader: e.target.value as Settings["reader"],
              })
            }
          >
            <option value="paged">单页翻页</option>
            <option value="scroll">连续滚动</option>
          </select>
        </label>
      </header>
      <div ref={readingArea} className={`reading-area ${config.reader}`}>
        {error ? (
          <Empty
            icon={<WifiOff />}
            title="章节加载失败"
            text={error}
            action={
              <button
                className="primary-button"
                onClick={() => setRetry((v) => v + 1)}
              >
                重试
              </button>
            }
          />
        ) : !loaded ? (
          <div className="loading-line">
            <LoaderCircle className="spin" />
            正在打开故事…
          </div>
        ) : config.reader === "paged" ? (
          pages[index] && (
            <AssetImage
              retryable
              config={config}
              path={
                typeof pages[index] === "string"
                  ? (pages[index] as string)
                  : undefined
              }
              blob={
                pages[index] instanceof Blob
                  ? (pages[index] as Blob)
                  : undefined
              }
              alt={`第 ${index + 1} 页`}
            />
          )
        ) : (
          pages.map((p, i) => (
            <figure data-page={i} key={i}>
              <AssetImage
                retryable
                config={config}
                path={typeof p === "string" ? p : undefined}
                blob={p instanceof Blob ? p : undefined}
                alt={`第 ${i + 1} 页`}
              />
              <figcaption>
                {i + 1} / {pages.length}
              </figcaption>
            </figure>
          ))
        )}
      </div>
      {pages.length > 0 && (
        <div className="reader-controls">
          <button
            className="icon-button"
            disabled={index === 0}
            aria-label="上一页"
            onClick={() => move(index - 1)}
          >
            <ChevronLeft size={24} />
          </button>
          <span>
            {index + 1} <small>/ {pages.length}</small>
          </span>
          <input
            aria-label="阅读页码"
            type="range"
            min={0}
            max={pages.length - 1}
            value={index}
            onChange={(e) => move(Number(e.target.value))}
          />
          <button
            className="icon-button"
            disabled={index === pages.length - 1}
            aria-label="下一页"
            onClick={() => move(index + 1)}
          >
            <ChevronRight size={24} />
          </button>
        </div>
      )}
    </div>
  );
}
