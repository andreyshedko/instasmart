import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Compass,
  Bookmark,
  User,
  Settings,
  ArrowUpRight,
  ArrowDown,
  ArrowUp,
  X,
  Share2,
  Search,
  Sparkles,
  Check,
  Plus,
  Download,
  Leaf,
  ChevronRight,
  Clock,
  SlidersHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import "@fontsource-variable/manrope";
import "@fontsource-variable/literata";
import "@fontsource-variable/literata/wght-italic.css";
import { baseIds, cards } from "./catalog";
import { useStore, rank, localAnalytics, profileSnapshot } from "./store";
import { createSessionTracker } from "./session";
import { createProfileBackup, parseProfileBackup } from "./profileBackup";
import { highlightParts, matchesQuery } from "./search";
import { applyLocalContent } from "./localContent";
import { loadMoreCards, readFeedSources } from "./feed";
import { ErrorBoundary } from "./ErrorBoundary";
import { useServiceWorkerUpdate } from "./useServiceWorkerUpdate";
import { assetUrl, initNativeDeepLinks, isNativeApp, publicOrigin } from "./native";
import LegalPage from "./LegalPage";
import ResetPasswordPage from "./ResetPasswordPage";
import { downloadCardImage } from "./cardImage";
import { AccountPanel } from "./AccountPanel";
import { APP_VERSION, RELEASE_NOTES } from "./version";
import { consumeOAuthCallback, startCloudAutoSync, syncProfileNow, takeOAuthSync } from "./cloudSync";
import { refreshServerContent } from "./serverContent";
import { initMonitoring, reportError } from "./monitoring";
import "./style.css";
import { topics, catalog } from "./catalog";
import {CollectionEditor} from "./Collections";
import type {Collection} from "./collectionData";
import { useDialogFocus } from "./useDialogFocus";
import { CategoryMark } from "./CategoryMark";
import { ProfileStats } from "./ProfileStats";
import { dueReview } from "./review";
import { recommend } from "./recommend";
import { ReadingDeck, type DeckNavigation } from "./ReadingDeck";

const nativeApp = isNativeApp();
const AdminApp = nativeApp ? null : React.lazy(() => import("./admin"));
applyLocalContent();
startCloudAutoSync();
consumeOAuthCallback();
initMonitoring();

function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, index) =>
        part.match ? <mark key={index}>{part.text}</mark> : part.text,
      )}
    </>
  );
}

function App() {
  const [feedVersion, setFeedVersion] = useState(0);
  const [feedState, setFeedState] = useState<"idle" | "loading" | "offline" | "empty">("idle");
  const [gestureHint, setGestureHint] = useState(() => {
    try {
      return localStorage.getItem("curious.gestureHint") !== "1";
    } catch {
      return false;
    }
  });
  const { updateReady, applyUpdate, dismiss } = useServiceWorkerUpdate();
  const s = useStore();
  const [page, P] = useState("Лента");
  const [mode, M] = useState("Для меня");
  const [modal, D] = useState("");
  const [query, Q] = useState("");
  const [filter, F] = useState("");
  const [toast, T] = useState("");
  const [review, showReview] = useState("");
  const [answerVisible, showAnswer] = useState(false);
  const reviewCard = cards.find((c) => c.id === review);
  const collections=s.collections;
  useDialogFocus(modal);
  const [collectionFilter,chooseCollection]=useState("");
  const updateCollections=(list:Collection[])=>s.set({collections:list});
  const active = cards[s.index % cards.length];
  const sheetRef = useRef(modal);
  sheetRef.current = modal;
  const notify = (v: string) => {
    T(v);
    setTimeout(() => T(""), 2500);
  };
  useEffect(() => {
    if (!s.ready) return;
    if (takeOAuthSync()) void syncProfileNow().catch(() => {});
    void refreshServerContent();
    const id = location.pathname.split("/card/")[1]?.split("/")[0];
    if (id) {
      const i = cards.findIndex((c) => c.id === id);
      if (i >= 0) s.set({ index: i });
    }
    const tracker = createSessionTracker(localAnalytics.track);
    tracker.start();
    const onVisibility = () => tracker.onVisibility(document.hidden);
    const end = () => tracker.end();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", end);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", end);
      tracker.end();
    };
  }, [s.ready]);
  useEffect(() => {
    if (!s.ready || page !== "Лента" || s.index !== useStore.getState().index)
      return;
    s.act("card_viewed", active.id);
    const due = dueReview(
      useStore.getState().events,
      useStore.getState().repeats,
    );
    showReview(due || "");
    showAnswer(false);
    if (due) s.act("review_shown", due);
    let seconds = 0,
      unflushed = 0;
    const flush = () => {
      if (unflushed) {
        s.act("reading_time", active.id, unflushed);
        unflushed = 0;
      }
    };
    const timer = setInterval(() => {
      if (
        document.hidden ||
        (sheetRef.current && sheetRef.current !== "detail")
      )
        return;
      seconds++;
      unflushed++;
      if (unflushed >= 10) flush();
      if (
        seconds ===
        Math.max(15, Math.round(active.content.split(/\s+/).length / 2.5))
      )
        localAnalytics.track("card_read", active.id);
    }, 1000);
    const onVisibility = () => {
      if (document.hidden) flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
      if (
        seconds < 2 &&
        !document.hidden &&
        useStore.getState().index !== s.index
      )
        s.act("card_skipped", active.id);
    };
  }, [active.id, s.ready, page]);
  useLayoutEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;
    const applyTheme = () => {
      root.dataset.theme = s.theme === "system" ? (system.matches ? "dark" : "light") : s.theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute(
        "content", getComputedStyle(root).getPropertyValue("--bg").trim(),
      );
    };
    applyTheme();
    if (s.theme === "system") {
      system.addEventListener("change", applyTheme);
      return () => system.removeEventListener("change", applyTheme);
    }
  }, [s.theme]);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--scale", String(s.size));
  }, [s.size]);
  const deck = useRef<DeckNavigation>(null);
  const trail = useRef<number[]>([]);
  const forward = React.useMemo(
    () =>
      recommend(
        useStore.getState(),
        mode === "Удиви меня",
        Math.random,
        mode === "По темам" ? filter : "",
      ),
    [
      s.index,
      s.ready,
      s.saved,
      s.liked,
      s.hidden,
      s.preferred,
      s.resetAt,
      feedVersion,
      mode,
      filter,
    ],
  );
  const backward =
    trail.current[trail.current.length - 1] ??
    (s.index + cards.length - 1) % cards.length;
  const relevantCards =
    mode === "По темам" && filter
      ? cards.filter((card) => card.category === filter)
      : cards;
  const unseenCount = relevantCards.filter(
    (card) => !s.hidden.includes(card.id) && !s.seen.includes(card.id),
  ).length;
  useEffect(() => {
    if (!s.ready || feedState !== "idle" || unseenCount > 2) return;
    if (!readFeedSources().some((source) => source.enabled && source.kind !== "reference"))
      return;
    setFeedState("loading");
    void loadMoreCards({
      preferred: useStore.getState().preferred,
      category: mode === "По темам" && filter ? filter : undefined,
    })
      .then((result) => {
        if (result.added > 0) {
          setFeedVersion((value) => value + 1);
          setFeedState("idle");
        } else {
          setFeedState(result.offline ? "offline" : "empty");
        }
      })
      .catch(() => {
        setFeedState("offline");
      });
  }, [s.ready, unseenCount, feedState, feedVersion, mode, filter]);
  useEffect(() => {
    const online = () => setFeedState("idle");
    window.addEventListener("online", online);
    const onContent = () => setFeedVersion((value) => value + 1);
    window.addEventListener("curious-content-updated", onContent);
    if (useStore.getState().ready) void refreshServerContent();
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("curious-content-updated", onContent);
    };
  }, []);
  const next = (delta: number) => {
    const state = useStore.getState();
    if (delta > 0) {
      const currentActive = cards[state.index % cards.length];
      const relevant =
        mode === "По темам" && filter
          ? cards.filter((card) => card.category === filter)
          : cards;
      const hasUnseen = relevant.some(
        (card) =>
          card.id !== currentActive.id &&
          !state.hidden.includes(card.id) &&
          !state.seen.includes(card.id),
      );
      if (
        !hasUnseen &&
        feedState !== "loading" &&
        readFeedSources().some((source) => source.enabled)
      ) {
        setFeedState("loading");
        const topic = mode === "По темам" ? filter : "";
        void loadMoreCards({
          preferred: state.preferred,
          category: topic || undefined,
        })
          .then((result) => {
            const latest = useStore.getState();
            if (result.added > 0) {
              setFeedVersion((value) => value + 1);
              setFeedState("idle");
            } else {
              setFeedState(result.offline ? "offline" : "empty");
            }
            trail.current.push(latest.index);
            latest.set({
              index: recommend(latest, mode === "Удиви меня", Math.random, topic),
            });
          })
          .catch(() => {
            const latest = useStore.getState();
            setFeedState("offline");
            trail.current.push(latest.index);
            latest.set({
              index: recommend(latest, mode === "Удиви меня", Math.random, topic),
            });
          });
        return;
      }
      trail.current.push(state.index);
      state.set({ index: forward });
    } else {
      const latest = useStore.getState();
      const previous =
        trail.current[trail.current.length - 1] ??
        (latest.index + cards.length - 1) % cards.length;
      trail.current.pop();
      latest.set({ index: previous });
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        D("");
        return;
      }
      if (
        page !== "Лента" ||
        (e.target as HTMLElement).tagName === "INPUT" ||
        modal
      )
        return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!e.repeat) deck.current?.turn(1);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!e.repeat) deck.current?.turn(-1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [s.index, modal, page, forward, backward]);
  const copyLink = async () => {
    const url = publicOrigin() + "/card/" + active.id;
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      else {
        const field = document.createElement("textarea");
        field.value = url;
        document.body.append(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw Error();
      }
      s.act("card_shared", active.id);
      notify("Ссылка скопирована");
    } catch {
      notify("Выделите ссылку и скопируйте вручную");
    }
  };
  const share = async () => {
    const url = publicOrigin() + "/card/" + active.id;
    if (!navigator.share) {
      await copyLink();
      return;
    }
    try {
      await navigator.share({ title: active.title, url });
      s.act("card_shared", active.id);
    } catch {
      /* The user dismissed the native share sheet. */
    }
  };
  const hideActive = () => {
    s.act("hidden", active.id);
    next(1);
  };
  const exportProfile = () => {
    const data = JSON.stringify(
      createProfileBackup(profileSnapshot(useStore.getState())),
      null,
      2,
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([data], { type: "application/json" }),
    );
    a.download = "curious-profile.json";
    a.click();
    URL.revokeObjectURL(a.href);
    notify("Профиль экспортирован");
  };
  const importProfile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      s.set(parseProfileBackup(data));
      chooseCollection("");
      notify("Профиль восстановлен");
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Не удалось прочитать файл",
      );
    }
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        Перейти к содержимому
      </a>
      <aside>
        <a className="brand" href="/">
          <img className="brand-icon" src="/brand/icon-white-180.png" alt="" width={38} height={38} />
          умлента<span className="dot">.</span>
        </a>
        <p className="tagline">Листай с пользой</p>
        <nav aria-label="Основная навигация">
          {[
            ["Лента", Compass],
            ["Темы", Leaf],
            ["Сохранённое", Bookmark],
            ["Профиль", User],
          ].map(([label, Icon]) => (
            <button
              key={String(label)}
              className={page === label ? "selected" : ""}
              onClick={() => { P(String(label)); Q(""); F(""); if(label==="Темы") M("По темам"); }}
            >
              {React.createElement(Icon as typeof Compass, { size: 21 })}
              <span className="nav-label">{String(label)}</span>
              {label === "Сохранённое" && s.saved.length > 0 && (
                <small>{s.saved.length}</small>
              )}
            </button>
          ))}
        </nav>
        <div style={{ flex: 1 }} />
        <button className="settings" onClick={() => D("settings")}>
          <Settings size={19} /> Настройки
        </button>
      </aside>
      <main id="main-content" tabIndex={-1}>
        <header>
          <span className="mobile-brand">
            <img src="/brand/icon-white-180.png" alt="" width={30} height={30} />
            умлента.
          </span>
          <div className="modes" role="group" aria-label="Режим ленты">
            {["Для меня", "Удиви меня", "По темам"].map((m) => (
              <button
                className={mode === m ? "active" : ""}
                aria-pressed={mode === m}
                onClick={() => {
                  M(m);
                  if (m === "По темам") P("Темы");
                  else {
                    P("Лента");
                    if (m === "Удиви меня") {
                      trail.current.push(s.index);
                      s.set({ index: recommend(s, true) });
                    }
                  }
                }}
                key={m}
              >
                {m === "Удиви меня" && <Sparkles size={14} />} {m}
              </button>
            ))}
          </div>
          <button
            className="icon"
            aria-label="Настройки"
            onClick={() => D("settings")}
          >
            <SlidersHorizontal size={20} />
          </button>
        </header>
        {page === "Лента" ? (
          <div className="reading-layout">
            <div className="feed-column">
              {gestureHint && (
                <div className="gesture-hint" role="note">
                  <span>
                    <strong>Как листать:</strong> свайп вверх или вниз, двойное
                    касание — лайк, «Чуть глубже» — подробности и источник.
                  </span>
                  <button
                    type="button"
                    aria-label="Скрыть подсказку"
                    onClick={() => {
                      setGestureHint(false);
                      try {
                        localStorage.setItem("curious.gestureHint", "1");
                      } catch {
                        /* ignore */
                      }
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              {feedState !== "idle" && (
                <div
                  className={"feed-status" + (feedState === "loading" ? " loading" : "")}
                  role="status"
                  aria-live="polite"
                >
                  {feedState === "loading"
                    ? "Подгружаем новые материалы…"
                    : feedState === "offline"
                      ? "Вы офлайн — показываем уже загруженные материалы."
                      : "Источники пока не дали новых карточек — повторяем лучшее из уже прочитанного."}
                </div>
              )}
              {reviewCard && s.repeats && (
                <div className="review-prompt">
                  <span className="eyebrow">Вспомнить прочитанное</span>
                  <h3>Помнишь: {reviewCard.title}?</h3>
                  {answerVisible ? (
                    <p>{reviewCard.content}</p>
                  ) : (
                    <button className="pill" onClick={() => showAnswer(true)}>
                      Показать объяснение
                    </button>
                  )}
                  <button className="pill" onClick={() => showReview("")}>
                    Пропустить
                  </button>
                </div>
              )}
              <ReadingDeck
                openShare={() => D("share")}
                hide={hideActive}
                navigation={deck}
                previous={backward}
                following={forward}
                index={s.index}
                move={next}
                openDetails={() => {
                  s.act("card_expanded", active.id);
                  D("detail");
                }}
              />

            </div>
            <div className="right-rail">
              <div className="today">
                <h2>По теме</h2>
                {active.relatedCardIds
                  .flatMap((id) => catalog.byId(id) ?? [])
                  .filter((c) => !s.hidden.includes(c.id))
                  .map((c) => (
                    <button
                      className="related-link"
                      key={c.id}
                      onClick={() => {
                        trail.current.push(s.index);
                        s.set({ index: cards.indexOf(c) });
                      }}
                    >
                      {c.title}
                      <ArrowUpRight size={16} />
                    </button>
                  ))}
              </div>
              <div className="topic-suggest">
                <span className="eyebrow">КУДА ОТПРАВИМСЯ ДАЛЬШЕ?</span>
                {["Человеческий мозг", "Космос", "Философия"].map((t, i) => (
                  <button
                    onClick={() => {
                      F(t);
                      P("Темы");
                    }}
                    key={t}
                  >
                    <span className={"topic-icon t" + i}>
                      {i === 0 ? (
                        <Sparkles size={18} />
                      ) : i === 1 ? (
                        <Compass size={18} />
                      ) : (
                        <BookOpen size={18} />
                      )}
                    </span>
                    {t}
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </div>
            <div className="arrows">
              <button aria-label="Предыдущая карточка" onClick={() => deck.current?.turn(-1)}>
                <ArrowUp size={19} />
              </button>
              <button aria-label="Следующая карточка" onClick={() => deck.current?.turn(1)}>
                <ArrowDown size={19} />
              </button>
            </div>
          </div>
        ) : (
          <section className="library">
            <h1>{page}</h1>
            {page === "Профиль" ? (
              <>
                <p>Без аккаунта. Всё хранится на этом устройстве.</p>
                <ProfileStats />
                <h2>История открытий</h2>
                <label className="search"><Search size={20}/><input aria-label="Поиск по истории" placeholder="Поиск по истории" value={query} onChange={e=>Q(e.target.value)}/></label>
                <select aria-label="Категория в истории" value={filter} onChange={e=>F(e.target.value)}><option value="">Все темы</option>{topics.map(t=><option key={t}>{t}</option>)}</select>
                {Array.from(
                  new Set(
                    s.events
                      .filter((e) => e.name === "card_viewed")
                      .slice()
                      .reverse()
                      .map((e) => e.id),
                  ),
                )
                  .flatMap((id) => catalog.byId(id) ?? [])
                  .filter(c=>(!filter||c.category===filter)&&matchesQuery(c,query))
                  .map((c) => (
                    <button
                      className="list-card"
                      key={c.id}
                      onClick={() => {
                        s.set({ index: cards.indexOf(c) });
                        P("Лента");
                      }}
                    >
                      <Highlight text={c.title} query={query} />
                      <ArrowUpRight />
                    </button>
                  ))}
                <button className="pill" onClick={exportProfile}>
                  Экспорт профиля JSON
                </button>
                <label className="pill import-profile">
                  Импорт профиля
                  <input
                    type="file"
                    hidden
                    accept="application/json,.json"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importProfile(file);
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                <label className="search">
                  <Search size={20} />
                  <input
                    aria-label="Поиск по карточкам"
                    placeholder="Что вам интересно?"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                </label>
                {page === "Темы" && (
                  <div className="topic-grid">
                    {topics.map((t, i) => (
                      <button
                        className={filter === t ? "chosen" : ""}
                        aria-pressed={filter === t}
                        key={t}
                        onClick={() => {
                          F(filter === t ? "" : t);
                          s.act("topic_selected", t);
                        }}
                      >
                        <CategoryMark category={t} size={22} />
                        <span className="topic-name">{t}</span>
                        <ArrowUpRight size={16} />
                      </button>
                    ))}
                  </div>
                )}
                {page === "Сохранённое" && (
                  <>
                    <select aria-label="Категория в сохранённом" value={filter} onChange={e=>F(e.target.value)}><option value="">Все темы</option>{topics.map(t=><option key={t}>{t}</option>)}</select>
                    <button className="pill" onClick={() => D("collection")}>
                      <Plus size={16} />
                      Создать коллекцию
                    </button>
                    {collections.map((c) => (
                      <button
                        className={
                          "pill " +
                          (collectionFilter === c.name ? "chosen" : "")
                        }
                        key={c.name}
                        onClick={() =>
                          chooseCollection(
                            collectionFilter === c.name ? "" : c.name,
                          )
                        }
                      >
                        {c.name}
                      </button>
                    ))}
                  </>
                )}
                {filter && (
                  <button className="pill" onClick={() => F("")}>
                    {filter} <X size={14} />
                  </button>
                )}
                {rank(cards, s.seen, s.hidden)
                  .filter(
                    (c) =>
                      (page !== "Сохранённое" ||
                        (s.saved.includes(c.id) &&
                          (!collectionFilter ||
                            collections
                              .find((col) => col.name === collectionFilter)
                              ?.ids.includes(c.id)))) &&
                      (!filter || c.category === filter) &&
                      matchesQuery(c, query),
                  )
                  .map((c) => (
                    <button
                      key={c.id}
                      className="list-card"
                      onClick={() => {
                        s.set({ index: cards.indexOf(c) });
                        P("Лента");
                      }}
                    >
                      <span>
                        <small>{c.category}</small>
                        <h2>
                          <Highlight text={c.title} query={query} />
                        </h2>
                      </span>
                      <ArrowUpRight />
                    </button>
                  ))}
                {page === "Сохранённое" && !s.saved.length && (
                  <p className="empty">
                    Сохраняйте идеи, к которым хочется вернуться.
                    <br />
                    Всё начинается с одной карточки.
                  </p>
                )}
                {page === "Темы" &&
                  filter &&
                  !cards.some((c) => c.category === filter) && (
                    <p>
                      Материалы этой темы ещё проходят редакционную проверку.
                    </p>
                  )}
              </>
            )}
          </section>
        )}
      </main>
      <AnimatePresence>
        {modal && (
          <div className="overlay" onClick={() => D("")}>
            <motion.section
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              className="sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Подробности и настройки"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                className="close icon"
                aria-label="Закрыть"
                onClick={() => D("")}
              >
                <X />
              </button>
              {modal === "detail" ? (
                <>
                  <span className="eyebrow">
                    ЧУТЬ ГЛУБЖЕ · {active.category}
                  </span>
                  <h2>{active.title}</h2>
                  <p>{active.content}</p>
                  <p>{active.extendedContent}</p>
                  {active.sources.map((source) => (
                    <a
                      key={source.url}
                      className="read-more"
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => s.act("source_opened", active.id)}
                    >
                      Источник: {source.title}
                      <ArrowUpRight size={17} />
                    </a>
                  ))}
                  {active.image && (
                    <p className="image-credit">
                      Иллюстрация: {active.image.author} · {active.image.license}
                      {active.image.sourceUrl && (
                        <>
                          {" · "}
                          <a
                            href={active.image.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            источник
                          </a>
                        </>
                      )}
                    </p>
                  )}
                  <button
                    className="pill"
                    onClick={() => D("add-to-collection")}
                  >
                    В коллекцию
                  </button>
                  <button
                    className="pill"
                    onClick={() => {
                      hideActive();
                      D("");
                    }}
                  >
                    Не интересно
                  </button>
                  <p className="tags">{active.tags.join(" · ")}</p>
                  <h3>Связанные карточки</h3>
                  {active.relatedCardIds
                    .flatMap((id) => catalog.byId(id) ?? [])
                    .filter((c) => !s.hidden.includes(c.id))
                    .map((c) => (
                      <button
                        className="list-card"
                        key={c.id}
                        onClick={() => {
                          s.set({ index: cards.indexOf(c) });
                          D("");
                        }}
                      >
                        {c.title}
                        <ChevronRight />
                      </button>
                    ))}
                </>
              ) : modal === "settings" ? (
                <>
                  <h2>Как вам удобно</h2>
                  <p className="app-version">УмЛента · версия {APP_VERSION}</p>
                  <details className="whats-new">
                    <summary>Что нового</summary>
                    <ul>
                      {RELEASE_NOTES.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </details>
                  <AccountPanel />
                  <fieldset className="font-setting">
                    <legend>Размер текста</legend>
                    <div className="font-controls">
                      <button type="button" aria-label="Уменьшить текст" disabled={s.size <= 0.9} onClick={() => s.set({size: Math.max(0.9, Math.round(s.size * 10 - 1) / 10)})}>А−</button>
                      <input aria-label="Размер текста" type="range" min="0.9" max="2" step="0.1" value={s.size} aria-valuetext={Math.round(s.size * 100) + "%"} onChange={(e) => s.set({size: Number(e.target.value)})}/>
                      <button type="button" aria-label="Увеличить текст" disabled={s.size >= 2} onClick={() => s.set({size: Math.min(2, Math.round(s.size * 10 + 1) / 10)})}>А+</button>
                    </div>
                    <p className="font-preview"><output>{Math.round(s.size * 100)}%</output> Так выглядит текст карточки.</p>
                  </fieldset>
                  <h3>Оформление</h3>
                  <div className="pills">
                    {["light", "dark", "system"].map((t, i) => (
                      <button
                        className={"pill " + (s.theme === t ? "chosen" : "")}
                        key={t}
                        aria-pressed={s.theme === t}
                        onClick={() => s.set({ theme: t })}
                      >
                        {["Светлое", "Тёмное", "Системное"][i]}
                      </button>
                    ))}
                  </div>
                  <h3>Интересные темы</h3>
                  <div className="preference-list">
                    {topics.map((topic) => (
                      <button
                        key={topic}
                        aria-pressed={s.preferred.includes(topic)}
                        className={
                          "pill " +
                          (s.preferred.includes(topic) ? "chosen" : "")
                        }
                        onClick={() =>
                          s.set({
                            preferred: s.preferred.includes(topic)
                              ? s.preferred.filter((t) => t !== topic)
                              : [...s.preferred, topic],
                          })
                        }
                      >
                        {topic}
                      </button>
                    ))}
                  </div>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={s.repeats}
                      onChange={(e) => s.set({ repeats: e.target.checked })}
                    />{" "}
                    Вопросы для повторения
                  </label>
                  <p>
                    Через сутки прочитанная идея может встретиться снова. Не
                    чаще одного раза за 20 просмотров.
                  </p>
                  <button
                    className="pill"
                    onClick={() => {
                      s.set({ preferred: [], hidden: [], resetAt: Date.now() });
                      notify("Предпочтения сброшены");
                    }}
                  >
                    Сбросить рекомендации
                  </button>
                  <button className="pill" onClick={() => D("clear")}>
                    Очистить локальные данные
                  </button>
                  <button className="pill" onClick={() => D("privacy")}>
                    Конфиденциальность и данные
                  </button>
                  <a className="pill" href="/privacy">
                    Политика конфиденциальности
                  </a>
                  <a className="pill" href="/terms">
                    Условия использования
                  </a>
                  {!nativeApp && (
                    <a className="pill" href="/admin">
                      Админ-панель
                    </a>
                  )}
                </>
              ) : modal === "clear" ? (
                <>
                  <h2>Удалить данные устройства?</h2>
                  <p>Сохранения, лайки и история будут удалены.</p>
                  <button
                    className="pill"
                    onClick={() => {
                      s.set({
                        saved: [],
                        liked: [],
                        seen: [],
                        events: [],
                        archivedSeconds: 0,
                        hidden: [],
                        preferred: [],
                        resetAt: 0,
                        theme: "system",
                        size: 1,
                        repeats: true,
                        index: 0,
                      });
                      s.set({collections:[]});
                      chooseCollection("");
                      localStorage.removeItem("collections");
                      D("");
                      notify("Данные удалены");
                    }}
                  >
                    Удалить данные
                  </button>
                </>
              ) : modal === "privacy" ? (
                <>
                  <h2>Конфиденциальность и данные</h2>
                  <p>
                    «УмЛента» не требует регистрации и не отправляет историю
                    чтения на сервер. Сохранения, коллекции, настройки, история и
                    события аналитики хранятся только в этом браузере (IndexedDB и
                    localStorage).
                  </p>
                  <p>
                    Внешняя аналитика и рекламные сети не подключены. Экспорт
                    профиля и аналитики создаёт файл на вашем устройстве и никуда
                    его не загружает.
                  </p>
                  <p>
                    Тексты карточек — авторские пересказы идей со ссылками на
                    первоисточники; цитаты приведены с указанием авторов.
                    Иллюстрации — оригинальные работы проекта. Сторонние
                    источники ленты загружаются только по заданным вами URL в
                    админ-панели.
                  </p>
                  <p>
                    Полностью удалить локальные данные можно в настройках кнопкой
                    «Очистить локальные данные».
                  </p>
                  <p>
                    <a href="/privacy">Открыть полную политику</a> ·{" "}
                    <a href="/terms">Условия использования</a>
                  </p>
                  <button className="pill" onClick={() => D("settings")}>
                    Назад к настройкам
                  </button>
                </>
              ) : modal === "collection" || modal === "add-to-collection" ? (
                <CollectionEditor
                  collections={collections}
                  id={modal === "add-to-collection" ? active.id : undefined}
                  update={updateCollections}
                  active={collectionFilter}
                  select={chooseCollection}
                />
              ) : (
                <>
                  <h2>Поделиться открытием</h2>
                  <button className="list-card" onClick={copyLink}>
                    Скопировать ссылку
                    <Share2 />
                  </button>
                  <input
                    className="name"
                    aria-label="Ссылка на карточку"
                    readOnly
                    value={publicOrigin() + "/card/" + active.id}
                    onFocus={(e) => e.target.select()}
                  />
                  {typeof navigator.share === "function" && (
                    <button className="pill" onClick={share}>
                      Поделиться…
                    </button>
                  )}
                  <a
                    className="list-card"
                    href={
                      "https://t.me/share/url?url=" +
                      encodeURIComponent(
                        publicOrigin() + "/card/" + active.id,
                      ) +
                      "&text=" +
                      encodeURIComponent(active.title)
                    }
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => s.act("card_shared", active.id)}
                  >
                    Отправить в Telegram
                    <ArrowUpRight />
                  </a>
                  {baseIds.has(active.id) ? (
                    <>
                      <h3>Сохранить картинку</h3>
                      <a
                        href={assetUrl("/share/" + active.id + "-1920.png")}
                        download
                        className="pill"
                        onClick={() => s.act("card_shared", active.id)}
                      >
                        <Download size={16} />
                        Сохранить картинку
                      </a>
                    </>
                  ) : (
                    <>
                      <h3>Сохранить картинку</h3>
                      <button
                        className="pill"
                        onClick={() => {
                          s.act("card_shared", active.id);
                          void downloadCardImage(active)
                            .then(() => notify("Картинка сохранена"))
                            .catch(() => notify("Не удалось создать картинку"));
                        }}
                      >
                        <Download size={16} />
                        Сохранить картинку
                      </button>
                      <p className="share-note">
                        Карточка добавлена из локального источника — PNG будет
                        создан на устройстве.
                      </p>
                    </>
                  )}
                </>
              )}
            </motion.section>
          </div>
        )}
      </AnimatePresence>
      {updateReady && (
        <div className="update-banner" role="status" aria-live="polite">
          <span>Доступна новая версия приложения</span>
          <button className="pill" onClick={applyUpdate}>
            Обновить
          </button>
          <button className="pill" onClick={dismiss}>
            Позже
          </button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
void initNativeDeepLinks();
const normalizedPath = location.pathname
  .replace(/\/index\.html$/, "")
  .replace(/\/+$/, "");
const isAdmin = !nativeApp && normalizedPath === "/admin";
if (nativeApp && normalizedPath === "/admin")
  history.replaceState(null, "", "/");
const legal =
  normalizedPath === "/privacy"
    ? "privacy"
    : normalizedPath === "/terms"
      ? "terms"
      : normalizedPath === "/account-deletion" || normalizedPath === "/delete-account"
        ? "deletion"
        : null;
const resetPassword = normalizedPath === "/reset-password";
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    {isAdmin && AdminApp ? (
      <React.Suspense
        fallback={<div className="fatal-error">Загрузка админ-панели…</div>}
      >
        <AdminApp />
      </React.Suspense>
    ) : legal ? (
      <LegalPage kind={legal} />
    ) : resetPassword ? (
      <ResetPasswordPage />
    ) : (
      <App />
    )}
  </ErrorBoundary>,
);
