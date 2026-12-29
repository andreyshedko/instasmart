import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AdminServerPanel } from "./AdminServerPanel";
import { exportAnalytics } from "./analyticsExport";
import { useStore } from "./store";
import { assetUrl } from "./native";
import { generateReel } from "./reelCanvas";
import { api, getToken, githubStartUrl, setToken, serverEnabled, type ApiUser } from "./api";
import { currentUser, notifyAuthChange, onAuthChange } from "./cloudSync";
import { refreshServerContent } from "./serverContent";
import {
  LogIn,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  Film,
  Image as ImageIcon,
  ImageOff,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import "./admin.css";
import { baseCards, baseIds, cards } from "./catalog";
import {
  CARD_COLORS,
  CARD_TYPES,
  CATEGORIES,
  toRawCard,
  type CardImage,
  type CardType,
  type RawContentCard,
  type VerificationStatus,
} from "./content";
import { sanitizeRawCard, type KnownCard } from "./ingest";
import { localIllustration, readImageFile } from "./illustration";
import { isDuplicateCard } from "./moderation";
import {
  clearFeedCache,
  deleteCatalogCard,
  readAdminContent,
  readFeedCache,
  resetAdminContent,
  resetBaseCard,
  saveAdminContent,
  upsertAdminCard,
  approveFeedCard,
  rejectFeedCard,
  pendingFeedCards,
} from "./localContent";
import {
  DEFAULT_FEED_PARAMS,
  checkAndCacheSource,
  newFeedSourceId,
  normalizeFeedSource,
  readFeedMeta,
  readFeedSources,
  saveFeedSources,
  sourceSummary,
  type FeedOrder,
  type FeedSource,
  type FeedSourceParams,
} from "./feed";

const typeLabels: Record<CardType, string> = {
  fact: "Интересный факт",
  science: "Научное объяснение",
  thought: "Мысленный эксперимент",
  book: "Идея из книги",
  quiz: "Вопрос читателю",
  history: "История",
  effect: "Психологический эффект",
  quote: "Цитата",
  myth: "Миф или правда",
  comparison: "Сравнение величин",
  tip: "Практический совет",
  paradox: "Парадокс",
  connection: "Необычная связь",
};

const statusLabels: Record<VerificationStatus, string> = {
  verified: "проверена",
  draft: "черновик",
  needs_review: "нужна проверка",
};

interface CardRow {
  raw: RawContentCard;
  origin: "base" | "admin" | "feed" | "pending";
  deleted: boolean;
  published: boolean;
}

function buildRows(): CardRow[] {
  const admin = readAdminContent();
  const adminById = new Map(admin.cards.map((card) => [card.id, card]));
  const deleted = new Set(admin.deleted);
  const publishedIds = new Set(cards.map((card) => card.id));
  const rows: CardRow[] = [];
  const seen = new Set<string>();
  for (const base of baseCards) {
    const override = adminById.get(base.id);
    const raw = override ?? toRawCard(base);
    rows.push({
      raw,
      origin: override ? "admin" : "base",
      deleted: !override && deleted.has(base.id),
      published: publishedIds.has(base.id),
    });
    seen.add(base.id);
  }
  for (const raw of admin.cards) {
    if (seen.has(raw.id)) continue;
    rows.push({
      raw,
      origin: "admin",
      deleted: false,
      published: publishedIds.has(raw.id),
    });
    seen.add(raw.id);
  }
  for (const card of cards) {
    if (seen.has(card.id)) continue;
    rows.push({
      raw: toRawCard(card),
      origin: "feed",
      deleted: false,
      published: true,
    });
    seen.add(card.id);
  }
  for (const entry of pendingFeedCards()) {
    if (seen.has(entry.card.id)) continue;
    rows.push({
      raw: entry.card,
      origin: "pending",
      deleted: false,
      published: false,
    });
    seen.add(entry.card.id);
  }
  return rows;
}

interface CardForm {
  id: string;
  type: CardType;
  category: string;
  title: string;
  subtitle: string;
  content: string;
  detail: string;
  url: string;
  source: string;
  author: string;
  bookTitle: string;
  color: string;
  tags: string;
  legend: string;
  publishedAt: string;
  verificationStatus: VerificationStatus;
  relatedCardIds: string;
  options: string;
  correct: string;
  imageUrl: string;
  imageAlt: string;
  imageAuthor: string;
  imageLicense: string;
  imageSourceUrl: string;
  imageKind: string;
}

function toForm(raw: RawContentCard): CardForm {
  return {
    id: raw.id,
    type: raw.type,
    category: raw.category,
    title: raw.title,
    subtitle: raw.subtitle ?? "",
    content: raw.content,
    detail: raw.detail,
    url: raw.url,
    source: raw.source,
    author: raw.author ?? "",
    bookTitle: raw.bookTitle ?? "",
    color: raw.color,
    tags: raw.tags.join(", "),
    legend: raw.legend ?? "",
    publishedAt: raw.publishedAt ?? "",
    verificationStatus: raw.verificationStatus,
    relatedCardIds: raw.relatedCardIds.join(", "),
    options: (raw.options ?? []).join("\n"),
    correct: String(raw.correct ?? 0),
    imageUrl: raw.image?.url ?? "",
    imageAlt: raw.image?.alt ?? "",
    imageAuthor: raw.image?.author ?? "",
    imageLicense: raw.image?.license ?? "",
    imageSourceUrl: raw.image?.sourceUrl ?? "",
    imageKind: raw.image?.kind ?? "stock",
  };
}

function emptyForm(category: string): CardForm {
  return {
    id: "",
    type: "fact",
    category,
    title: "",
    subtitle: "",
    content: "",
    detail: "",
    url: "",
    source: "",
    author: "",
    bookTitle: "",
    color: "peach",
    tags: "",
    legend: "",
    publishedAt: "",
    verificationStatus: "verified",
    relatedCardIds: "",
    options: "Вариант 1\nВариант 2",
    correct: "0",
    imageUrl: "",
    imageAlt: "",
    imageAuthor: "",
    imageLicense: "",
    imageSourceUrl: "",
    imageKind: "stock",
  };
}

function formToRaw(form: CardForm): Record<string, unknown> {
  const list = (value: string) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const raw: Record<string, unknown> = {
    id: form.id.trim(),
    type: form.type,
    category: form.category,
    title: form.title,
    subtitle: form.subtitle || undefined,
    content: form.content,
    detail: form.detail,
    url: form.url,
    source: form.source,
    author: form.author || undefined,
    bookTitle: form.bookTitle || undefined,
    color: form.color,
    tags: list(form.tags),
    legend: form.legend || undefined,
    publishedAt: form.publishedAt || undefined,
    verificationStatus: form.verificationStatus,
    relatedCardIds: list(form.relatedCardIds),
  };
  if (form.type === "quiz") {
    raw.options = form.options
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
    raw.correct = Number(form.correct);
  }
  if (form.imageUrl.trim()) {
    raw.image = {
      url: form.imageUrl.trim(),
      alt: form.imageAlt.trim() || form.title.trim(),
      ...(form.imageAuthor.trim() ? { author: form.imageAuthor.trim() } : {}),
      ...(form.imageLicense.trim() ? { license: form.imageLicense.trim() } : {}),
      ...(form.imageSourceUrl.trim() ? { sourceUrl: form.imageSourceUrl.trim() } : {}),
      ...(["original", "stock", "ai"].includes(form.imageKind)
        ? { kind: form.imageKind }
        : {}),
    };
  }
  return raw;
}

function emptySource(category: string): FeedSource {
  return {
    id: newFeedSourceId(),
    name: "",
    url: "",
    category,
    enabled: true,
    kind: "json",
    moderation: "auto",
    params: { ...DEFAULT_FEED_PARAMS },
  };
}

function formatTime(value?: number) {
  if (!value) return "ещё не проверялся";
  return new Intl.DateTimeFormat("ru", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function AdminAnalyticsExport() {
  const events = useStore((state) => state.events);
  return (
    <article className="admin-card">
      <h2><FileJson size={20} /> Аналитика устройства</h2>
      <p>
        Технический экспорт локальных событий для разработчиков и исследований.
        Обычному пользователю этот раздел не показывается. Событий: {events.length}.
      </p>
      <div className="admin-form-actions">
        <button
          type="button"
          className="admin-primary"
          disabled={!events.length}
          onClick={() => exportAnalytics(events, false)}
        >
          <Download size={16} /> Экспорт аналитики JSON
        </button>
        <button
          type="button"
          className="admin-primary"
          disabled={!events.length}
          onClick={() => exportAnalytics(events, true)}
        >
          <Download size={16} /> Экспорт CSV
        </button>
      </div>
    </article>
  );
}

function paginationItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((page) => pages.add(page));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((page) => pages.add(page));
  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const result: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) result.push("ellipsis");
    result.push(page);
    previous = page;
  }
  return result;
}

export default function AdminApp() {
  const [serverMode] = useState(serverEnabled);
  const [adminUser, setAdminUser] = useState<ApiUser | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState(serverMode);
  const [portalError, setPortalError] = useState("");
  const [githubEnabled, setGithubEnabled] = useState<boolean | null>(null);
  const [githubCallbackUrl, setGithubCallbackUrl] = useState("");
  const [tab, setTab] = useState<"cards" | "sources" | "server" | "transfer">("cards");
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [cardSort, setCardSort] = useState<"new" | "old" | "default">("new");
  const [showDeleted, setShowDeleted] = useState(false);
  const [cardPage, setCardPage] = useState(1);
  const [cardPageSize, setCardPageSize] = useState(20);
  const [cardForm, setCardForm] = useState<CardForm | null>(null);
  const [cardError, setCardError] = useState("");
  const [busyIllustration, setBusyIllustration] = useState(false);
  const [busyGenerate, setBusyGenerate] = useState(false);
  const [illustrationError, setIllustrationError] = useState("");
  const [illustrationAttempt, setIllustrationAttempt] = useState(0);
  const [seenIllustrations, setSeenIllustrations] = useState<string[]>([]);
  const [reelBusy, setReelBusy] = useState<string | null>(null);
  const [reelProgress, setReelProgress] = useState({ elapsed: 0, total: 0 });
  const [reelPreview, setReelPreview] = useState<{
    cardId: string;
    title: string;
    videoUrl: string;
    coverUrl: string | null;
    caption: string;
    extension: "mp4";
    duration: number;
    scenes: number;
  } | null>(null);
  const [imagePreview, setImagePreview] = useState<{
    url: string;
    alt: string;
    author?: string;
    license?: string;
    sourceUrl?: string;
  } | null>(null);
  const [sourceForm, setSourceForm] = useState<FeedSource | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [busySource, setBusySource] = useState("");
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    const onContent = () => setRevision((value) => value + 1);
    window.addEventListener("curious-content-updated", onContent);
    return () => window.removeEventListener("curious-content-updated", onContent);
  }, []);
  useEffect(() => {
    if (!reelPreview) return;
    return () => {
      URL.revokeObjectURL(reelPreview.videoUrl);
      if (reelPreview.coverUrl) URL.revokeObjectURL(reelPreview.coverUrl);
    };
  }, [reelPreview]);
  const notify = (value: string) => {
    setMessage(value);
    setTimeout(() => setMessage(""), 4000);
  };
  useEffect(() => {
    if (!serverMode) return;
    let cancelled = false;
    const hashMatch = /(?:^|[#&])token=([^&]+)/.exec(location.hash);
    if (hashMatch) {
      setToken(decodeURIComponent(hashMatch[1]));
      history.replaceState(null, "", location.pathname + location.search);
      notifyAuthChange();
    }
    const params = new URLSearchParams(location.search);
    const githubResult = params.get("github");
    if (githubResult === "denied")
      setPortalError("Этот GitHub-аккаунт не входит в список администраторов");
    else if (githubResult === "error")
      setPortalError("Не удалось войти через GitHub. Попробуйте ещё раз.");
    if (githubResult) {
      params.delete("github");
      history.replaceState(
        null,
        "",
        location.pathname + (params.toString() ? "?" + params.toString() : ""),
      );
    }
    void api
      .githubStatus()
      .then((result) => {
        if (!cancelled) {
          setGithubEnabled(Boolean(result.enabled));
          setGithubCallbackUrl(result.callbackUrl || "");
        }
      })
      .catch(() => {
        if (!cancelled) setGithubEnabled(false);
      });
    const check = async () => {
      if (!getToken()) {
        if (!cancelled) {
          setAdminUser(null);
          setCheckingAdmin(false);
        }
        return;
      }
      const next = await currentUser();
      if (cancelled) return;
      setAdminUser(next && next.role === "admin" ? next : null);
      setCheckingAdmin(false);
      if (next && next.role === "admin") void refreshServerContent();
    };
    void check();
    const off = onAuthChange(() => void check());
    return () => {
      cancelled = true;
      off();
    };
  }, [serverMode]);
  const rows = useMemo(() => buildRows(), [revision]);
  const admin = useMemo(() => readAdminContent(), [revision]);
  const feedCache = useMemo(() => readFeedCache(), [revision]);
  const sources = useMemo(() => readFeedSources(), [revision]);
  const meta = useMemo(() => readFeedMeta(), [revision]);

  const rowAddedTime = (row: CardRow) => {
    const value =
      row.raw.publishedAt || row.raw.createdAt || row.raw.updatedAt || "";
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : 0;
  };
  const filteredRows = rows
    .filter((row) => {
      if (row.deleted && !showDeleted) return false;
      const needle = query.trim().toLowerCase().replaceAll("ё", "е");
      const haystack = normalize(row.raw.title + " " + row.raw.id + " " + row.raw.category).replaceAll("ё", "е");
      return (
        (!needle || haystack.includes(needle)) &&
        (!categoryFilter || row.raw.category === categoryFilter)
      );
    })
    .sort((a, b) => {
      if (cardSort === "default") return 0;
      const diff = rowAddedTime(b) - rowAddedTime(a);
      return cardSort === "new" ? diff : -diff;
    });
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / cardPageSize));
  const safePage = Math.min(cardPage, totalPages);
  const pageStart = (safePage - 1) * cardPageSize;
  const pagedRows = filteredRows.slice(pageStart, pageStart + cardPageSize);
  const publishedCount = cards.length;
  const draftCount = rows.filter((row) => row.published === false).length;
  const enabledSources = sources.filter((source) => source.enabled).length;
  const sourceCategories = new Set(sources.map((source) => source.category)).size;

  useEffect(() => {
    setCardPage(1);
  }, [query, categoryFilter, cardSort, showDeleted, cardPageSize]);
  useEffect(() => {
    if (cardPage > totalPages) setCardPage(totalPages);
  }, [cardPage, totalPages]);
  function goToPage(next: number) {
    setCardPage(Math.min(totalPages, Math.max(1, next)));
    requestAnimationFrame(() =>
      document.querySelector(".admin-list")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }
  useEffect(() => {
    setIllustrationAttempt(0);
    setSeenIllustrations([]);
    setIllustrationError("");
  }, [cardForm?.id]);

  async function resolveIllustration(
    form: CardForm,
    variant = 0,
    mode: "pick" | "generate" = "pick",
    excludeUrls: string[] = [],
  ): Promise<CardImage> {
    if (serverEnabled()) {
      try {
        const result = await api.adminIllustration({
          title: form.title,
          category: form.category,
          content: form.content,
          detail: form.detail,
          color: form.color,
          legend: form.legend,
          variant,
          mode,
          excludeUrls,
        });
        return result.image;
      } catch (error) {
        // «Подобрать» не должна незаметно включать генерацию: показываем ошибку.
        if (mode === "pick") {
          throw Error(
            error instanceof Error && error.message && !/Ошибка запроса|API не настроен|Сервер недоступен/.test(error.message)
              ? error.message
              : "Сервер подбора иллюстраций недоступен. Нажмите «Сгенерировать», чтобы создать иллюстрацию.",
          );
        }
      }
    }
    if (mode === "pick") {
      throw Error("Подбор фото доступен в серверной админке. Нажмите «Сгенерировать», чтобы создать иллюстрацию.");
    }
    return localIllustration(
      {
        id: form.id || "new",
        title: form.title || "УмЛента",
        category: form.category,
        color: form.color,
        legend: form.legend,
      },
      variant,
    );
  }
  function applyImageToForm(image: CardImage) {
    setCardForm((form) =>
      form
        ? {
            ...form,
            imageUrl: image.url,
            imageAlt: image.alt,
            imageAuthor: image.author ?? "",
            imageLicense: image.license ?? "",
            imageSourceUrl: image.sourceUrl ?? "",
            imageKind: image.kind ?? "original",
          }
        : form,
    );
  }
  async function pickIllustration() {
    if (!cardForm) return;
    setBusyIllustration(true);
    setCardError("");
    setIllustrationError("");
    try {
      const variant = illustrationAttempt;
      setIllustrationAttempt(variant + 1);
      const excludeUrls = [
        ...seenIllustrations,
        ...(cardForm.imageUrl ? [cardForm.imageUrl] : []),
      ];
      const image = await resolveIllustration(cardForm, variant, "pick", excludeUrls);
      setSeenIllustrations((items) =>
        [...items.filter((url) => url !== image.url), image.url].slice(-40),
      );
      applyImageToForm(image);
    } catch (error) {
      const text =
        error instanceof Error ? error.message : "Не удалось подобрать иллюстрацию";
      setCardError(text);
      setIllustrationError(text);
    } finally {
      setBusyIllustration(false);
    }
  }
  async function generateIllustration() {
    if (!cardForm) return;
    setBusyGenerate(true);
    setCardError("");
    setIllustrationError("");
    try {
      const variant = illustrationAttempt;
      setIllustrationAttempt(variant + 1);
      const excludeUrls = [
        ...seenIllustrations,
        ...(cardForm.imageUrl ? [cardForm.imageUrl] : []),
      ];
      const image = await resolveIllustration(cardForm, variant, "generate", excludeUrls);
      setSeenIllustrations((items) =>
        [...items.filter((url) => url !== image.url), image.url].slice(-40),
      );
      applyImageToForm(image);
    } catch (error) {
      const text =
        error instanceof Error ? error.message : "Не удалось сгенерировать иллюстрацию";
      setCardError(text);
      setIllustrationError(text);
    } finally {
      setBusyGenerate(false);
    }
  }
  async function saveCard(event: FormEvent) {
    event.preventDefault();
    if (!cardForm) return;
    try {
      const known: KnownCard[] = cards.map((card) => ({
        id: card.id,
        category: card.category,
      }));
      let rawForSave = formToRaw(cardForm);
      const isExisting = rows.some((row) => row.raw.id === cardForm.id.trim());
      if (!isExisting && !cardForm.imageUrl.trim()) {
        setBusyIllustration(true);
        try {
          const image = await resolveIllustration(cardForm, 0, "pick");
          rawForSave = { ...rawForSave, image };
        } catch {
          /* фото не найдено — карточка сохранится без иллюстрации, её можно сгенерировать вручную */
        }
      }
      const clean = sanitizeRawCard(rawForSave, known, {
        allowDraft: true,
      });
      const existing = rows.map((row) => row.raw).filter((card) => card.id !== clean.id);
      if (isDuplicateCard(clean, existing))
        throw Error("Похожая карточка уже есть в каталоге (совпадает заголовок или текст)");
      upsertAdminCard(clean);
      setCardForm(null);
      setCardError("");
      setCardPage(1);
      refresh();
      notify("Карточка сохранена");
    } catch (error) {
      setCardError(error instanceof Error ? error.message : "Не удалось сохранить карточку");
    } finally {
      setBusyIllustration(false);
    }
  }

  async function removeCardById(id: string) {
    deleteCatalogCard(id);
    refresh();
    if (getToken()) {
      try {
        await api.adminDeleteCard(id);
        await refreshServerContent();
      } catch {
        /* локально карточка уже удалена */
      }
      refresh();
    }
    notify("Карточка удалена");
  }

  function removeCard(row: CardRow) {
    if (row.deleted) return;
    void removeCardById(row.raw.id);
  }

  async function syncSource(source: FeedSource, removed = false) {
    if (!getToken()) return;
    try {
      if (removed) await api.adminDeleteSource(source.id);
      else await api.adminSaveSource(source);
    } catch {
      /* Локальная копия сохранена; сервер можно синхронизировать кнопкой «Опубликовать источники». */
    }
  }

  function saveSource(event: FormEvent) {
    event.preventDefault();
    if (!sourceForm) return;
    if (!sourceForm.name.trim()) {
      setSourceError("Укажите название источника");
      return;
    }
    try {
      const url = new URL(sourceForm.url.trim());
      if (!["http:", "https:"].includes(url.protocol))
        throw Error("URL должен начинаться с http:// или https://");
    } catch {
      setSourceError("Укажите корректный URL источника");
      return;
    }
    if (!CATEGORIES.includes(sourceForm.category as (typeof CATEGORIES)[number])) {
      setSourceError("Выберите категорию");
      return;
    }
    const list = sources.some((source) => source.id === sourceForm.id)
      ? sources.map((source) =>
          source.id === sourceForm.id
            ? { ...sourceForm, name: sourceForm.name.trim(), url: sourceForm.url.trim(), params: { ...sourceForm.params } }
            : source,
        )
      : [...sources, { ...sourceForm, name: sourceForm.name.trim(), url: sourceForm.url.trim(), params: { ...sourceForm.params } }];
    saveFeedSources(list);
    const savedSource = list.find((item) => item.id === sourceForm.id);
    if (savedSource) void syncSource(savedSource);
    setSourceForm(null);
    setSourceError("");
    refresh();
    notify(getToken() ? "Источник сохранён и отправлен на сервер" : "Источник сохранён локально");
  }

  async function makeReel(card: RawContentCard) {
    if (reelBusy) return;
    setReelBusy(card.id);
    setReelProgress({ elapsed: 0, total: 0 });
    notify("Подбираем иллюстрацию и готовим MP4…");
    try {
      let coverImageUrl = card.image?.url;
      if (!coverImageUrl && getToken()) {
        try {
          const picked = await api.adminIllustration({
            title: card.title,
            category: card.category,
            content: card.content,
            color: card.color,
            legend: card.legend,
            mode: "pick",
          });
          if (picked.image?.url) coverImageUrl = picked.image.url;
        } catch {
          /* fallback to local illustration inside generator */
        }
      }
      let proxiedUrl: string | null = null;
      if (coverImageUrl && /^https?:/i.test(coverImageUrl) && getToken()) {
        try {
          const blob = await api.adminImage(coverImageUrl);
          proxiedUrl = URL.createObjectURL(blob);
          coverImageUrl = proxiedUrl;
        } catch {
          /* generator will try direct URL and fallback to local SVG */
        }
      }
      let result;
      try {
        result = await generateReel(card, {
          coverImageUrl,
          onProgress: (elapsed, total) => setReelProgress({ elapsed, total }),
        });
      } finally {
        if (proxiedUrl) URL.revokeObjectURL(proxiedUrl);
      }
      const videoUrl = URL.createObjectURL(result.blob);
      const coverUrl = result.coverBlob ? URL.createObjectURL(result.coverBlob) : null;
      setReelPreview({
        cardId: card.id,
        title: card.title,
        videoUrl,
        coverUrl,
        caption: result.caption,
        extension: result.extension,
        duration: result.duration,
        scenes: result.scenes,
      });
      notify(`Рилс готов (${result.duration.toFixed(1)} с) — проверьте предпросмотр перед скачиванием`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Не удалось создать рилс");
    } finally {
      setReelBusy(null);
      setReelProgress({ elapsed: 0, total: 0 });
    }
  }

  async function checkSource(source: FeedSource) {
    if (source.kind === "reference") {
      notify("Это справочный URL из карточек, а не JSON-лента. Замените URL и выберите тип «JSON-лента».");
      return;
    }
    setBusySource(source.id);
    try {
      const { result, added, pending: pendingCount } = await checkAndCacheSource(source);
      refresh();
      notify(
        source.moderation === "manual"
          ? `«${source.name}»: получено ${result.cards.length}, на модерации ${pendingCount}, отклонено ${result.rejected}`
          : `«${source.name}»: получено ${result.cards.length}, новых ${added}, отклонено ${result.rejected}`,
      );
    } catch (error) {
      refresh();
      notify(
        `«${source.name}»: ${error instanceof Error ? error.message : "ошибка загрузки"}`,
      );
    } finally {
      setBusySource("");
    }
  }

  async function importCards(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.cards)
          ? parsed.cards
          : null;
      if (!list) throw Error("Ожидался массив карточек или объект { cards: […] }");
      const current = readAdminContent();
      const known: KnownCard[] = cards.map((card) => ({
        id: card.id,
        category: card.category,
      }));
      const accepted: RawContentCard[] = [];
      let rejected = 0;
      for (const item of list) {
        try {
          const clean = sanitizeRawCard(item, known, { allowDraft: true });
          if (!clean.image?.url) {
            clean.image = localIllustration({
              id: clean.id,
              title: clean.title,
              category: clean.category,
              color: clean.color,
              legend: clean.legend,
            });
          }
          known.push({ id: clean.id, category: clean.category });
          accepted.push(clean);
        } catch {
          rejected++;
        }
      }
      const byId = new Map(current.cards.map((card) => [card.id, card]));
      for (const card of accepted) byId.set(card.id, card);
      saveAdminContent({
        cards: [...byId.values()],
        deleted: current.deleted.filter((id) => !accepted.some((card) => card.id === id)),
      });
      refresh();
      notify(`Импортировано карточек: ${accepted.length}, отклонено: ${rejected}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Не удалось импортировать файл");
    }
  }

  async function importSources(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.sources)
          ? parsed.sources
          : null;
      if (!list) throw Error("Ожидался массив источников или объект { sources: […] }");
      const normalized = list
        .map((source: unknown) => normalizeFeedSource(source))
        .filter((source: FeedSource | null): source is FeedSource => source !== null);
      if (!normalized.length) throw Error("В файле нет корректных источников");
      const byId = new Map(sources.map((source) => [source.id, source]));
      for (const source of normalized) byId.set(source.id, source);
      saveFeedSources([...byId.values()]);
      refresh();
      notify(`Импортировано источников: ${normalized.length}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Не удалось импортировать источники");
    }
  }

  function download(name: string, data: unknown) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const updateParam = <K extends keyof FeedSourceParams>(
    key: K,
    value: FeedSourceParams[K],
  ) => {
    setSourceForm((form) => (form ? { ...form, params: { ...form.params, [key]: value } } : form));
  };

  if (serverMode && checkingAdmin)
    return (
      <div className="admin">
        <div className="admin-card">Проверяем доступ к серверной админке…</div>
      </div>
    );
  if (serverMode && !adminUser)
    return (
      <div className="admin">
        <div className="admin-top">
          <div>
            <h1>Админ-панель «УмЛента»</h1>
            <p className="admin-subtitle">Вход администратора для управления серверным каталогом.</p>
          </div>
        </div>
        <div className="admin-form">
          <div className="admin-form-head">
            <h2>Вход в админку</h2>
          </div>
          {portalError && <p className="admin-error" role="alert">{portalError}</p>}
          {githubEnabled ? (
            <>
              <a className="admin-primary github-login" href={githubStartUrl("/admin")}>
                <LogIn size={18} /> Войти через GitHub
              </a>
              <p className="admin-muted">
                Доступ разрешён только GitHub-аккаунтам из списка администраторов.
              </p>
            </>
          ) : githubEnabled === false ? (
            <p className="admin-error">
              Вход через GitHub не настроен или неверно заданы GITHUB_CLIENT_ID,
              GITHUB_CLIENT_SECRET и ADMIN_GITHUB_LOGINS.
            </p>
          ) : (
            <p className="admin-muted">Проверяем настройки входа…</p>
          )}
          {githubCallbackUrl && (
            <p className="admin-muted">
              Callback URL GitHub OAuth App: <code>{githubCallbackUrl}</code>
            </p>
          )}
        </div>
      </div>
    );
  return (
    <div className="admin">
      <div className="admin-top">
        <a className="admin-back" href="/">
          <ArrowLeft size={18} /> К ленте
        </a>
        <div>
          <h1>Админ-панель «УмЛента»</h1>
          <p className="admin-subtitle">
            Локальный редактор: изменения сохраняются в этом браузере.
          </p>
        </div>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Разделы админки">
        <button
          role="tab"
          aria-selected={tab === "cards"}
          className={tab === "cards" ? "active" : ""}
          onClick={() => setTab("cards")}
        >
          Карточки <span>{publishedCount}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "sources"}
          className={tab === "sources" ? "active" : ""}
          onClick={() => setTab("sources")}
        >
          Источники ленты <span>{enabledSources}/{sources.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "server"}
          className={tab === "server" ? "active" : ""}
          onClick={() => setTab("server")}
        >
          Сервер
        </button>
        <button
          role="tab"
          aria-selected={tab === "transfer"}
          className={tab === "transfer" ? "active" : ""}
          onClick={() => setTab("transfer")}
        >
          Импорт и экспорт
        </button>
      </div>

      {tab === "cards" && (
        <section className="admin-panel">
          <div className="admin-stats">
            <div><strong>{publishedCount}</strong><span>опубликовано</span></div>
            <div><strong>{rows.filter((row) => !row.deleted && row.raw.image?.url).length}</strong><span>с иллюстрациями</span></div>
            <div><strong>{draftCount}</strong><span>скрыто/черновики</span></div>
            <div><strong>{admin.cards.length}</strong><span>локальных правок</span></div>
            <div><strong>{feedCache.length}</strong><span>загружено из лент</span></div>
            <div><strong>{sourceCategories}/16</strong><span>категорий с источниками</span></div>
          </div>
          <div className="admin-toolbar">
            <label className="search admin-search">
              <Search size={18} />
              <input
                aria-label="Поиск по карточкам"
                placeholder="Поиск по названию, id или категории"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              aria-label="Фильтр по категории"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="">Все категории</option>
              {CATEGORIES.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
            <select
              aria-label="Сортировка карточек"
              value={cardSort}
              onChange={(event) =>
                setCardSort(event.target.value as "new" | "old" | "default")
              }
            >
              <option value="new">Сначала новые</option>
              <option value="old">Сначала старые</option>
              <option value="default">По умолчанию</option>
            </select>
            <label className="admin-muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(event) => setShowDeleted(event.target.checked)}
              />
              Скрытые ({rows.filter((row) => row.deleted).length})
            </label>
            <button
              className="admin-primary"
              onClick={() => {
                setCardError("");
                setCardForm(emptyForm(categoryFilter || "Наука"));
              }}
            >
              <Plus size={17} /> Новая карточка
            </button>
          </div>

          {cardForm && (
            <form className="admin-form" onSubmit={saveCard}>
              <div className="admin-form-head">
                <h2>{cardForm.id && rows.some((row) => row.raw.id === cardForm.id) ? "Редактирование карточки" : "Новая карточка"}</h2>
                <button type="button" className="admin-ghost" onClick={() => setCardForm(null)}>
                  Закрыть
                </button>
              </div>
              {cardError && <p className="admin-error" role="alert">{cardError}</p>}
              <div className="admin-grid">
                <label>
                  <span>ID (slug)</span>
                  <input
                    value={cardForm.id}
                    readOnly={rows.some((row) => row.raw.id === cardForm.id)}
                    onChange={(event) => setCardForm({ ...cardForm, id: event.target.value })}
                    placeholder="naprimer-novaya-kartochka"
                    required
                  />
                </label>
                <label>
                  <span>Тип</span>
                  <select value={cardForm.type} onChange={(event) => setCardForm({ ...cardForm, type: event.target.value as CardType })}>
                    {CARD_TYPES.map((type) => <option key={type} value={type}>{typeLabels[type]}</option>)}
                  </select>
                </label>
                <label>
                  <span>Категория</span>
                  <select value={cardForm.category} onChange={(event) => setCardForm({ ...cardForm, category: event.target.value })}>
                    {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <label>
                  <span>Статус</span>
                  <select value={cardForm.verificationStatus} onChange={(event) => setCardForm({ ...cardForm, verificationStatus: event.target.value as VerificationStatus })}>
                    <option value="verified">проверена (в ленте)</option>
                    <option value="draft">черновик (скрыта)</option>
                    <option value="needs_review">нужна проверка (скрыта)</option>
                  </select>
                </label>
                <label className="admin-wide">
                  <span>Заголовок</span>
                  <input value={cardForm.title} onChange={(event) => setCardForm({ ...cardForm, title: event.target.value })} required />
                </label>
                <label className="admin-wide">
                  <span>Основной текст (15–40 секунд чтения)</span>
                  <textarea rows={3} value={cardForm.content} onChange={(event) => setCardForm({ ...cardForm, content: event.target.value })} required />
                </label>
                <label className="admin-wide">
                  <span>Подробное объяснение</span>
                  <textarea rows={3} value={cardForm.detail} onChange={(event) => setCardForm({ ...cardForm, detail: event.target.value })} required />
                </label>
                <label>
                  <span>Название источника</span>
                  <input value={cardForm.source} onChange={(event) => setCardForm({ ...cardForm, source: event.target.value })} required />
                </label>
                <label>
                  <span>URL источника (https)</span>
                  <input type="url" value={cardForm.url} onChange={(event) => setCardForm({ ...cardForm, url: event.target.value })} required />
                </label>
                <label>
                  <span>Автор</span>
                  <input value={cardForm.author} onChange={(event) => setCardForm({ ...cardForm, author: event.target.value })} />
                </label>
                <label>
                  <span>Книга / произведение</span>
                  <input value={cardForm.bookTitle} onChange={(event) => setCardForm({ ...cardForm, bookTitle: event.target.value })} />
                </label>
                <label>
                  <span>Цвет</span>
                  <select value={cardForm.color} onChange={(event) => setCardForm({ ...cardForm, color: event.target.value })}>
                    {CARD_COLORS.map((color) => <option key={color}>{color}</option>)}
                  </select>
                </label>
                <label>
                  <span>Теги (через запятую)</span>
                  <input value={cardForm.tags} onChange={(event) => setCardForm({ ...cardForm, tags: event.target.value })} placeholder="память, внимание" />
                </label>
                <label>
                  <span>Легенда для иллюстрации</span>
                  <input value={cardForm.legend} onChange={(event) => setCardForm({ ...cardForm, legend: event.target.value })} />
                </label>
                <label>
                  <span>Дата публикации (ISO)</span>
                  <input value={cardForm.publishedAt} onChange={(event) => setCardForm({ ...cardForm, publishedAt: event.target.value })} placeholder="2026-01-01" />
                </label>
                <label className="admin-wide">
                  <span>Связанные ID (через запятую; пусто — подберутся автоматически)</span>
                  <input value={cardForm.relatedCardIds} onChange={(event) => setCardForm({ ...cardForm, relatedCardIds: event.target.value })} />
                </label>
                {cardForm.type === "quiz" && (
                  <>
                    <label>
                      <span>Варианты ответа (каждый с новой строки)</span>
                      <textarea rows={4} value={cardForm.options} onChange={(event) => setCardForm({ ...cardForm, options: event.target.value })} />
                    </label>
                    <label>
                      <span>Индекс верного ответа (с 0)</span>
                      <input type="number" min="0" value={cardForm.correct} onChange={(event) => setCardForm({ ...cardForm, correct: event.target.value })} />
                    </label>
                  </>
                )}
              </div>
              <fieldset className="admin-image-fields">
                <legend>Иллюстрация</legend>
                <div className="admin-form-actions">
                  <button
                    type="button"
                    className="admin-ghost"
                    disabled={busyIllustration || busyGenerate || !cardForm.title.trim()}
                    onClick={() => void pickIllustration()}
                  >
                    {busyIllustration ? "Подбираем…" : "Подобрать иллюстрацию"}
                  </button>
                  <button
                    type="button"
                    className="admin-ghost"
                    disabled={busyIllustration || busyGenerate || !cardForm.title.trim()}
                    onClick={() => void generateIllustration()}
                  >
                    {busyGenerate ? "Генерируем…" : "Сгенерировать"}
                  </button>
                  {cardForm.imageUrl && (
                    <button
                      type="button"
                      className="admin-ghost"
                      disabled={busyIllustration || busyGenerate}
                      onClick={() =>
                        setCardForm((form) =>
                          form
                            ? {
                                ...form,
                                imageUrl: "",
                                imageAlt: "",
                                imageAuthor: "",
                                imageLicense: "",
                                imageSourceUrl: "",
                                imageKind: "stock",
                              }
                            : form,
                        )
                      }
                    >
                      Убрать иллюстрацию
                    </button>
                  )}
                  <span className="admin-muted">
                    Подобрать — только цветные фото из Openverse / Викисклада (CC0 / Public Domain / CC BY), без генерации и без гравюр/рисунков. Сгенерировать — DeepSeek SVG (при ключе) или новая оригинальная SVG.
                  </span>
                </div>
                {illustrationError && (
                  <p className="admin-error" role="alert">
                    {illustrationError}
                  </p>
                )}
                {cardForm.imageUrl && (
                  <button
                    type="button"
                    className="admin-image-preview-button"
                    title="Открыть предпросмотр иллюстрации"
                    onClick={() =>
                      setImagePreview({
                        url: cardForm.imageUrl,
                        alt: cardForm.imageAlt || "Превью иллюстрации",
                        author: cardForm.imageAuthor,
                        license: cardForm.imageLicense,
                        sourceUrl: cardForm.imageSourceUrl,
                      })
                    }
                  >
                    <img
                      className="admin-image-preview"
                      src={cardForm.imageUrl}
                      alt={cardForm.imageAlt || "Превью иллюстрации"}
                    />
                    <span className="admin-muted">Нажмите, чтобы увеличить</span>
                  </button>
                )}
                <label className="admin-ghost file-button admin-upload">
                  Загрузить файл иллюстрации
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      void readImageFile(file)
                        .then((dataUrl) =>
                          setCardForm((form) =>
                            form
                              ? {
                                  ...form,
                                  imageUrl: dataUrl,
                                  imageAlt: form.imageAlt || form.title,
                                  imageAuthor: form.imageAuthor || "Загружено пользователем",
                                  imageLicense: form.imageLicense || "Файл пользователя",
                                  imageKind: form.imageKind || "original",
                                }
                              : form,
                          ),
                        )
                        .catch((error) =>
                          setCardError(
                            error instanceof Error ? error.message : "Не удалось загрузить файл",
                          ),
                        );
                    }}
                  />
                </label>
                <div className="admin-grid">
                  <label className="admin-wide">
                    <span>URL иллюстрации</span>
                    <input value={cardForm.imageUrl} onChange={(event) => setCardForm({ ...cardForm, imageUrl: event.target.value })} />
                  </label>
                  <label>
                    <span>Alt-текст</span>
                    <input value={cardForm.imageAlt} onChange={(event) => setCardForm({ ...cardForm, imageAlt: event.target.value })} />
                  </label>
                  <label>
                    <span>Автор иллюстрации</span>
                    <input value={cardForm.imageAuthor} onChange={(event) => setCardForm({ ...cardForm, imageAuthor: event.target.value })} />
                  </label>
                  <label>
                    <span>Лицензия</span>
                    <input value={cardForm.imageLicense} onChange={(event) => setCardForm({ ...cardForm, imageLicense: event.target.value })} />
                  </label>
                  <label>
                    <span>Ссылка на источник иллюстрации</span>
                    <input value={cardForm.imageSourceUrl} onChange={(event) => setCardForm({ ...cardForm, imageSourceUrl: event.target.value })} />
                  </label>
                  <label>
                    <span>Тип иллюстрации</span>
                    <select value={cardForm.imageKind} onChange={(event) => setCardForm({ ...cardForm, imageKind: event.target.value })}>
                      <option value="stock">Сток / открытый источник</option>
                      <option value="ai">Сгенерирована DeepSeek</option>
                      <option value="original">Оригинальная редакционная</option>
                    </select>
                  </label>
                </div>
              </fieldset>
              <div className="admin-form-actions">
                <button type="submit" className="admin-primary" disabled={busyIllustration}>Сохранить карточку</button>
                <button type="button" className="admin-ghost" onClick={() => setCardForm(null)}>Отмена</button>
                {rows.some((row) => row.raw.id === cardForm.id) && (
                  <button
                    type="button"
                    className="admin-ghost"
                    onClick={() => {
                      if (baseIds.has(cardForm.id)) {
                        resetBaseCard(cardForm.id);
                        refresh();
                        notify("Возвращена базовая версия");
                      } else {
                        void removeCardById(cardForm.id);
                      }
                      setCardForm(null);
                    }}
                  >
                    <RotateCcw size={15} /> {baseIds.has(cardForm.id) ? "Вернуть базовую версию" : "Удалить карточку"}
                  </button>
                )}
              </div>
            </form>
          )}

          <div className="admin-list">
            {pagedRows.map((row) => (
              <article className={"admin-row" + (row.deleted ? " is-hidden" : "")} key={row.origin + ":" + row.raw.id}>
                <div className="admin-row-main">
                  <div className="admin-badges">
                    <span className={"badge " + row.raw.type}>{typeLabels[row.raw.type]}</span>
                    <span className="badge muted">{row.raw.category}</span>
                    <span className={"badge " + (row.published ? "ok" : "warn")}>
                      {row.published ? statusLabels[row.raw.verificationStatus] : row.deleted ? "скрыта локально" : statusLabels[row.raw.verificationStatus]}
                    </span>
                    <span className="badge muted">{row.origin === "base" ? "из каталога" : row.origin === "admin" ? "локальная правка" : row.origin === "pending" ? "ждёт модерации" : "из ленты"}</span>
                    {row.raw.image?.url ? (
                      <span
                        className="badge ok admin-illustration-icon"
                        role="img"
                        title={
                          row.raw.image.kind === "stock"
                            ? "Иллюстрация: фото"
                            : row.raw.image.kind === "ai"
                              ? "Иллюстрация: AI"
                              : "Иллюстрация: SVG"
                        }
                        aria-label={
                          row.raw.image.kind === "stock"
                            ? "Иллюстрация: фото"
                            : row.raw.image.kind === "ai"
                              ? "Иллюстрация: AI"
                              : "Иллюстрация: SVG"
                        }
                      >
                        {row.raw.image.kind === "stock" ? (
                          <Camera size={14} aria-hidden="true" />
                        ) : row.raw.image.kind === "ai" ? (
                          <Sparkles size={14} aria-hidden="true" />
                        ) : (
                          <ImageIcon size={14} aria-hidden="true" />
                        )}
                      </span>
                    ) : (
                      <span
                        className="badge muted admin-illustration-icon"
                        role="img"
                        title="Без иллюстрации"
                        aria-label="Без иллюстрации"
                      >
                        <ImageOff size={14} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <h3>{row.raw.title || "(без заголовка)"}</h3>
                  <p className="admin-id">{row.raw.id}</p>
                </div>
                <div className="admin-row-actions">
                  <button
                    type="button"
                    className="admin-ghost"
                    disabled={Boolean(reelBusy)}
                    title="Сгенерировать вертикальный Reels 1080×1920 в браузере (обычно 3–10 секунд)"
                    onClick={() => void makeReel(row.raw)}
                  >
                    <Film size={15} />{" "}
                    {reelBusy === row.raw.id
                      ? `Рилс… ${Math.min(reelProgress.elapsed, reelProgress.total || reelProgress.elapsed).toFixed(0)} с`
                      : "Сделать рилс"}
                  </button>
                  {baseIds.has(row.raw.id) && (
                    <a
                      className="admin-ghost"
                      href={assetUrl("/share/" + row.raw.id + "-1350.png")}
                      download
                      title="Скачать PNG 1080 × 1350 для ленты Instagram"
                    >
                      <Download size={15} /> PNG 4:5
                    </a>
                  )}
                  <button
                    type="button"
                    className="admin-ghost"
                    onClick={() => {
                      setCardError("");
                      setCardForm(toForm(row.raw));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <Pencil size={15} /> Редактировать
                  </button>
                  {row.origin === "pending" ? (
                    <>
                      <button
                        type="button"
                        className="admin-ghost"
                        onClick={() => {
                          approveFeedCard(row.raw.id);
                          refresh();
                          notify("Карточка одобрена и добавлена в ленту");
                        }}
                      >
                        <CheckCircle2 size={15} /> Одобрить
                      </button>
                      <button
                        type="button"
                        className="admin-ghost danger"
                        onClick={() => {
                          rejectFeedCard(row.raw.id);
                          refresh();
                          notify("Карточка отклонена");
                        }}
                      >
                        <Trash2 size={15} /> Отклонить
                      </button>
                    </>
                  ) : row.deleted ? (
                    <button
                      type="button"
                      className="admin-ghost"
                      onClick={() => {
                        resetBaseCard(row.raw.id);
                        refresh();
                        notify("Карточка возвращена в ленту");
                      }}
                    >
                      <RotateCcw size={15} /> Вернуть
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="admin-ghost danger"
                      onClick={() => removeCard(row)}
                    >
                      <Trash2 size={15} /> Удалить
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!filteredRows.length && <p className="admin-muted">Ничего не найдено.</p>}
          </div>
          {filteredRows.length > 0 && (
            <nav className="admin-pagination" aria-label="Страницы списка карточек">
              <span className="admin-muted">
                Показано {pageStart + 1}–{Math.min(pageStart + cardPageSize, filteredRows.length)} из {filteredRows.length}
              </span>
              <div className="admin-pagination-controls">
                <label className="admin-muted admin-page-size">
                  На странице
                  <select
                    aria-label="Карточек на странице"
                    value={cardPageSize}
                    onChange={(event) => setCardPageSize(Number(event.target.value))}
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
                {totalPages > 1 && (
                  <div className="admin-pages">
                    <button
                      type="button"
                      className="admin-ghost"
                      disabled={safePage <= 1}
                      onClick={() => goToPage(safePage - 1)}
                    >
                      Назад
                    </button>
                    {paginationItems(safePage, totalPages).map((item, index) =>
                      item === "ellipsis" ? (
                        <span className="admin-pages-ellipsis" key={"ellipsis-" + index} aria-hidden="true">
                          …
                        </span>
                      ) : (
                        <button
                          type="button"
                          key={item}
                          className={"admin-ghost" + (item === safePage ? " active" : "")}
                          aria-current={item === safePage ? "page" : undefined}
                          onClick={() => goToPage(item)}
                        >
                          {item}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      className="admin-ghost"
                      disabled={safePage >= totalPages}
                      onClick={() => goToPage(safePage + 1)}
                    >
                      Вперёд
                    </button>
                  </div>
                )}
              </div>
            </nav>
          )}
        </section>
      )}

      {tab === "sources" && (
        <section className="admin-panel">
          <div className="admin-notice">
            Для каждой категории можно задать несколько JSON-источников. Новые карточки
            запрашиваются, когда пользователь доходит до конца ленты; при отсутствии сети
            используются уже загруженные и закэшированные карточки.
          </div>
          {sourceForm && (
            <form className="admin-form" onSubmit={saveSource}>
              <div className="admin-form-head">
                <h2>{sources.some((source) => source.id === sourceForm.id) ? "Редактирование источника" : "Новый источник"}</h2>
                <button type="button" className="admin-ghost" onClick={() => setSourceForm(null)}>Закрыть</button>
              </div>
              {sourceError && <p className="admin-error" role="alert">{sourceError}</p>}
              <div className="admin-grid">
                <label>
                  <span>Название</span>
                  <input value={sourceForm.name} onChange={(event) => setSourceForm({ ...sourceForm, name: event.target.value })} required />
                </label>
                <label>
                  <span>Категория</span>
                  <select value={sourceForm.category} onChange={(event) => setSourceForm({ ...sourceForm, category: event.target.value })}>
                    {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <label>
                  <span>Тип источника</span>
                  <select value={sourceForm.kind ?? "json"} onChange={(event) => setSourceForm({ ...sourceForm, kind: event.target.value === "reference" ? "reference" : "json" })}>
                    <option value="json">JSON-лента (загружает карточки)</option>
                    <option value="reference">URL из существующих карточек (справочный)</option>
                  </select>
                </label>
                <label>
                  <span>Модерация новых карточек</span>
                  <select value={sourceForm.moderation ?? "auto"} onChange={(event) => setSourceForm({ ...sourceForm, moderation: event.target.value === "manual" ? "manual" : "auto" })}>
                    <option value="auto">Публиковать автоматически</option>
                    <option value="manual">Отправлять на модерацию</option>
                  </select>
                </label>
                <label className="admin-wide">
                  <span>URL источника (для JSON-ленты — http/https с CORS)</span>
                  <input type="url" value={sourceForm.url} onChange={(event) => setSourceForm({ ...sourceForm, url: event.target.value })} placeholder="https://example.org/feed.json" required />
                </label>
                <label>
                  <span>Лимит карточек за загрузку</span>
                  <input type="number" min="1" max="30" value={sourceForm.params.limit} onChange={(event) => updateParam("limit", Number(event.target.value))} />
                </label>
                <label>
                  <span>Порядок</span>
                  <select value={sourceForm.params.order} onChange={(event) => updateParam("order", event.target.value as FeedOrder)}>
                    <option value="newest">сначала новые</option>
                    <option value="oldest">сначала старые</option>
                    <option value="shortest">сначала короткие</option>
                    <option value="random">случайно</option>
                  </select>
                </label>
                <label>
                  <span>Мин. время чтения, сек</span>
                  <input type="number" min="0" max="40" value={sourceForm.params.minReadingSeconds} onChange={(event) => updateParam("minReadingSeconds", Number(event.target.value))} />
                </label>
                <label>
                  <span>Макс. время чтения, сек</span>
                  <input type="number" min="15" max="40" value={sourceForm.params.maxReadingSeconds} onChange={(event) => updateParam("maxReadingSeconds", Number(event.target.value))} />
                </label>
                <label>
                  <span>Теги «включить» (через запятую)</span>
                  <input value={sourceForm.params.includeTags.join(", ")} onChange={(event) => updateParam("includeTags", event.target.value.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean))} />
                </label>
                <label>
                  <span>Теги «исключить» (через запятую)</span>
                  <input value={sourceForm.params.excludeTags.join(", ")} onChange={(event) => updateParam("excludeTags", event.target.value.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean))} />
                </label>
                <label>
                  <span>Макс. возраст, дней (0 — без ограничения)</span>
                  <input type="number" min="0" max="3650" value={sourceForm.params.maxAgeDays} onChange={(event) => updateParam("maxAgeDays", Number(event.target.value))} />
                </label>
                <label>
                  <span>Пауза между проверками, минут</span>
                  <input type="number" min="0" max="10080" value={sourceForm.params.cooldownMinutes} onChange={(event) => updateParam("cooldownMinutes", Number(event.target.value))} />
                </label>
                <label className="admin-check">
                  <input type="checkbox" checked={sourceForm.enabled} onChange={(event) => setSourceForm({ ...sourceForm, enabled: event.target.checked })} />
                  <span>Источник включён</span>
                </label>
              </div>
              <div className="admin-form-actions">
                <button type="submit" className="admin-primary">Сохранить источник</button>
                <button type="button" className="admin-ghost" onClick={() => setSourceForm(null)}>Отмена</button>
              </div>
            </form>
          )}
          <div className="admin-source-groups">
            {CATEGORIES.map((category) => {
              const list = sources.filter((source) => source.category === category);
              return (
                <section className="admin-source-group" key={category}>
                  <div className="admin-group-head">
                    <h3>{category} <span>{list.length}</span></h3>
                    <button
                      type="button"
                      className="admin-ghost"
                      onClick={() => {
                        setSourceError("");
                        setSourceForm(emptySource(category));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      <Plus size={15} /> Добавить источник
                    </button>
                  </div>
                  {!list.length && <p className="admin-muted">Источники не заданы.</p>}
                  {list.map((source) => {
                    const info = meta[source.id];
                    return (
                      <article className="admin-source" key={source.id}>
                        <div className="admin-source-main">
                          <h4>
                            {source.name}{" "}
                            {source.kind === "reference" ? (
                              <>
                                <span className="badge muted">URL из карточек</span>
                                <span className="badge muted">справочный</span>
                              </>
                            ) : (
                              <>
                                <span className={"badge " + (source.enabled ? "ok" : "muted")}>
                                  {source.enabled ? "включён" : "выключен"}
                                </span>
                                {source.moderation === "manual" && (
                                  <span className="badge warn">модерация</span>
                                )}
                              </>
                            )}
                          </h4>
                          <a href={source.url} target="_blank" rel="noreferrer" className="admin-url">
                            <Link2 size={13} /> {source.url}
                          </a>
                          <p className="admin-params">{sourceSummary(source)}</p>
                          <p className="admin-meta">
                            {info
                              ? `${info.lastStatus === "ok" ? "Последняя проверка" : "Ошибка"}: ${formatTime(info.lastFetchedAt)} · ${info.lastMessage}`
                              : "Ещё не проверялся"}
                          </p>
                        </div>
                        <div className="admin-row-actions">
                          {source.kind !== "reference" && (
                            <>
                              <label className="admin-toggle" title="Включить или выключить источник">
                                <input
                                  type="checkbox"
                                  aria-label={"Включить источник " + source.name}
                                  checked={source.enabled}
                                  onChange={(event) => {
                                    const nextSource = { ...source, enabled: event.target.checked };
                                    saveFeedSources(
                                      sources.map((item) =>
                                        item.id === source.id ? nextSource : item,
                                      ),
                                    );
                                    void syncSource(nextSource);
                                    refresh();
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                className="admin-ghost"
                                disabled={busySource === source.id}
                                onClick={() => void checkSource(source)}
                              >
                                <RefreshCw size={15} className={busySource === source.id ? "spin" : ""} />
                                {busySource === source.id ? "Проверяем…" : "Проверить и загрузить"}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="admin-ghost"
                            onClick={() => {
                              setSourceError("");
                              setSourceForm({ ...source, params: { ...source.params, includeTags: [...source.params.includeTags], excludeTags: [...source.params.excludeTags] } });
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                          >
                            <Pencil size={15} /> Редактировать
                          </button>
                          <button
                            type="button"
                            className="admin-ghost danger"
                            onClick={() => {
                              saveFeedSources(sources.filter((item) => item.id !== source.id));
                              void syncSource(source, true);
                              refresh();
                              notify("Источник удалён");
                            }}
                          >
                            <Trash2 size={15} /> Удалить
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </section>
      )}

      {tab === "server" && <AdminServerPanel />}

      {tab === "transfer" && (
        <section className="admin-panel">
          <div className="admin-transfer-grid">
            <article className="admin-card">
              <h2><FileJson size={20} /> Каталог карточек</h2>
              <p>Экспорт всех опубликованных карточек в формате редакционного JSON. Импорт добавляет или обновляет карточки локально.</p>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="admin-primary"
                  onClick={() => {
                    download("umlenta-catalog.json", cards.map(toRawCard));
                    notify("Каталог экспортирован");
                  }}
                >
                  <Download size={16} /> Экспорт карточек JSON
                </button>
                <label className="admin-primary file-button">
                  <Upload size={16} /> Импорт карточек JSON
                  <input
                    type="file"
                    hidden
                    accept="application/json,.json"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importCards(file);
                    }}
                  />
                </label>
              </div>
            </article>
            <article className="admin-card">
              <h2><Link2 size={20} /> Источники ленты</h2>
              <p>Экспорт и импорт настроек категорийных источников. Формат: массив объектов с id, name, url, category, enabled и params.</p>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="admin-primary"
                  onClick={() => {
                    download("umlenta-feed-sources.json", sources);
                    notify("Источники экспортированы");
                  }}
                >
                  <Download size={16} /> Экспорт источников JSON
                </button>
                <label className="admin-primary file-button">
                  <Upload size={16} /> Импорт источников JSON
                  <input
                    type="file"
                    hidden
                    accept="application/json,.json"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importSources(file);
                    }}
                  />
                </label>
              </div>
            </article>
            <AdminAnalyticsExport />
            <article className="admin-card">
              <h2><Download size={20} /> Instagram-набор</h2>
              <p>
                У базовых карточек в списке есть кнопка «PNG 4:5» — это формат
                1080 × 1350 для ленты Instagram. Для пачки всех карточек с
                подписями выполните <code>npm run instagram:export</code> —
                появится папка <code>instagram-export/</code> с изображениями,
                captions.csv и captions.md.
              </p>
              <p>
                Для вертикальных Reels выполните <code>npm run reels:export</code>{" "}
                — появятся MP4 1080×1920 без звука, обложки и подписи в{" "}
                <code>reels-export/</code>. Можно ограничить набор:
                <code>npm run reels:export -- --limit 10</code> или{" "}
                <code>--ids venus,octopus</code>. Также у каждой карточки в списке
                есть кнопка «Сделать рилс»: она подбирает иллюстрацию для обложки
                (фото из Openverse/DeepSeek или оригинальную SVG), кодирует MP4
                (H.264) прямо в браузере (Chrome/Safari/Firefox, обычно 3–10 секунд)
                и открывает предпросмотр с видео, обложкой, подписью и кнопками
                скачивания MP4/PNG и копирования подписи.
              </p>
            </article>
            <article className="admin-card">
              <h2><CheckCircle2 size={20} /> Локальные данные</h2>
              <p>
                Сброс затрагивает только локальные правки каталога и кэш источников
                на этом устройстве.
              </p>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="admin-ghost"
                  onClick={() => {
                    resetAdminContent();
                    refresh();
                    notify("Локальные правки каталога сброшены");
                  }}
                >
                  <XCircle size={16} /> Сбросить правки каталога
                </button>
                <button
                  type="button"
                  className="admin-ghost danger"
                  onClick={() => {
                    clearFeedCache();
                    refresh();
                    notify("Кэш загруженных из лент карточек очищен");
                  }}
                >
                  <Trash2 size={16} /> Очистить кэш лент
                </button>
              </div>
            </article>
            <article className="admin-card admin-help">
              <h2>Формат JSON-ленты</h2>
              <p>Источник должен отдавать массив карточек или объект <code>{"{ cards: [...] }"}</code> с CORS-заголовками.</p>
              <pre>{`{
  "id": "novyj-fakt",
  "type": "fact",
  "title": "Заголовок",
  "content": "Основной текст до 40 секунд",
  "detail": "Подробное объяснение",
  "url": "https://source.example/item",
  "source": "Название источника",
  "tags": ["тема"],
  "color": "blue",
  "relatedCardIds": ["venus"]
}`}</pre>
              <p>Категория берётся из настроек источника. Статус, если не указан, считается проверенным; карточки с явным статусом draft или needs_review отклоняются.</p>
            </article>
          </div>
        </section>
      )}

      {reelPreview && (
        <div
          className="admin-preview-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Предпросмотр рилса"
          onClick={(event) => {
            if (event.target === event.currentTarget) setReelPreview(null);
          }}
        >
          <div className="admin-preview-modal">
            <div className="admin-preview-head">
              <h2>Предпросмотр рилса</h2>
              <button
                type="button"
                className="admin-ghost"
                aria-label="Закрыть предпросмотр"
                onClick={() => setReelPreview(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="admin-reel-layout">
              <div className="admin-reel-video">
                <video
                  src={reelPreview.videoUrl}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                />
              </div>
              <div className="admin-reel-side">
                <h3>{reelPreview.title}</h3>
                <p className="admin-muted">
                  {reelPreview.duration.toFixed(1)} с · сцен: {reelPreview.scenes} ·{" "}
                  {reelPreview.extension.toUpperCase()} · 1080×1920
                </p>
                {reelPreview.coverUrl && (
                  <img
                    className="admin-image-preview"
                    src={reelPreview.coverUrl}
                    alt="Обложка рилса"
                  />
                )}
                <pre className="admin-reel-caption">{reelPreview.caption}</pre>
                <div className="admin-form-actions">
                  <a
                    className="admin-primary"
                    href={reelPreview.videoUrl}
                    download={`reel-${reelPreview.cardId}.${reelPreview.extension}`}
                  >
                    <Download size={15} /> Скачать {reelPreview.extension.toUpperCase()}
                  </a>
                  {reelPreview.coverUrl && (
                    <a
                      className="admin-ghost"
                      href={reelPreview.coverUrl}
                      download={`reel-${reelPreview.cardId}-cover.png`}
                    >
                      <Download size={15} /> Обложка PNG
                    </a>
                  )}
                  <button
                    type="button"
                    className="admin-ghost"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(reelPreview.caption)
                        .then(() => notify("Подпись скопирована"))
                        .catch(() => notify("Не удалось скопировать подпись"));
                    }}
                  >
                    <Copy size={15} /> Скопировать подпись
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {imagePreview && (
        <div
          className="admin-preview-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Предпросмотр иллюстрации"
          onClick={(event) => {
            if (event.target === event.currentTarget) setImagePreview(null);
          }}
        >
          <div className="admin-preview-modal admin-image-modal">
            <div className="admin-preview-head">
              <h2>Предпросмотр иллюстрации</h2>
              <button
                type="button"
                className="admin-ghost"
                aria-label="Закрыть предпросмотр"
                onClick={() => setImagePreview(null)}
              >
                <X size={18} />
              </button>
            </div>
            <img className="admin-image-full" src={imagePreview.url} alt={imagePreview.alt} />
            <p className="admin-muted">
              {[imagePreview.author, imagePreview.license].filter(Boolean).join(" · ")}
              {imagePreview.sourceUrl ? (
                <>
                  {" · "}
                  <a href={imagePreview.sourceUrl} target="_blank" rel="noreferrer">
                    источник
                  </a>
                </>
              ) : null}
            </p>
          </div>
        </div>
      )}
      {message && (
        <div className="admin-toast" role="status" aria-live="polite">
          {message}
        </div>
      )}
    </div>
  );
}

function normalize(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}
