import { useEffect, useState } from "react";
import { Bell, CheckCircle2, CloudUpload, Database, LogIn, LogOut, RefreshCw } from "lucide-react";
import { api, getToken, githubStartUrl, serverEnabled, setToken, type ApiUser } from "./api";
import { notifyAuthChange } from "./cloudSync";
import { readAdminContent, readFeedCache } from "./localContent";
import { readFeedSources } from "./feed";
import type { RawContentCard } from "./content";
import { refreshServerContent } from "./serverContent";

interface Stats {
  users: number;
  pushSubscriptions: number;
  clientErrors: number;
  cardOverrides: number;
  feedSources: number;
  pendingCards?: number;
  publishedCards: number;
}

interface ErrorRow {
  id: string;
  message: string;
  url: string | null;
  created_at: string;
}

interface PendingCard {
  raw: RawContentCard;
  origin: string;
  deleted: boolean;
  published: boolean;
}

export function AdminServerPanel() {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [errors, setErrors] = useState<ErrorRow[]>([]);
  const [pending, setPending] = useState<PendingCard[]>([]);

  async function load() {
    const me = await api.me();
    setUser(me.user);
    if (me.user.role !== "admin") {
      setMessage("Этот аккаунт не является администратором");
      return;
    }
    const [nextStats, nextErrors, allCards] = await Promise.all([
      api.adminStats(),
      api.adminErrors(),
      api.adminCards(),
    ]);
    setStats(nextStats);
    setErrors(nextErrors.slice(0, 20));
    setPending(
      allCards.filter(
        (row) => !row.published && row.raw.verificationStatus === "needs_review",
      ),
    );
  }

  useEffect(() => {
    if (!getToken()) return;
    void load().catch(() => undefined);
  }, []);

  async function signOut() {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    setToken(null);
    notifyAuthChange();
    setUser(null);
    setStats(null);
    setErrors([]);
    setPending([]);
    setMessage("Сессия завершена");
  }

  async function publishCards() {
    setBusy("cards");
    setMessage("");
    try {
      const local = readAdminContent();
      let pushed = 0;
      for (const raw of local.cards) {
        await api.adminSaveCard(raw);
        pushed++;
      }
      for (const id of local.deleted) {
        await api.adminDeleteCard(id);
        pushed++;
      }
      await refreshServerContent();
      await load();
      setMessage(`Опубликовано локальных изменений карточек: ${pushed}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка публикации карточек");
    } finally {
      setBusy("");
    }
  }

  async function publishSources() {
    setBusy("sources");
    setMessage("");
    try {
      const local = readFeedSources();
      const remote = await api.adminSources();
      const localIds = new Set(local.map((source) => source.id));
      for (const source of local) await api.adminSaveSource(source);
      for (const source of remote)
        if (!localIds.has(source.id)) await api.adminDeleteSource(source.id);
      await refreshServerContent();
      await load();
      setMessage(`Источники опубликованы: ${local.length}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка публикации источников");
    } finally {
      setBusy("");
    }
  }

  async function pullServer() {
    setBusy("pull");
    setMessage("");
    try {
      const changed = await refreshServerContent();
      await load();
      setMessage(changed ? "Каталог и источники загружены с сервера" : "Сервер не вернул данных");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка загрузки с сервера");
    } finally {
      setBusy("");
    }
  }

  async function pushCatalogFromServer() {
    setBusy("catalog");
    try {
      const { cards } = await api.content();
      if (!cards.length) throw Error("На сервере нет карточек");
      const local = readAdminContent();
      const { saveAdminContent } = await import("./localContent");
      const existing = new Map(local.cards.map((card) => [card.id, card]));
      for (const card of cards) existing.set(card.id, card);
      saveAdminContent({ cards: [...existing.values()], deleted: local.deleted });
      setMessage(`Каталог сервера сохранён локально: ${cards.length} карточек`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка сохранения каталога");
    } finally {
      setBusy("");
    }
  }

  async function runIngest() {
    setBusy("ingest");
    setMessage("");
    try {
      const result = await api.adminIngest();
      setMessage(
        `Готово: отправлено на модерацию ${result.pending + (result.auto?.pending ?? 0)} (из источников ${result.pending}, автоматически ${result.auto?.pending ?? 0}), отклонено ${result.rejected + (result.auto?.rejected ?? 0)}, ошибок источников ${result.errors}`,
      );
      await load().catch(() => undefined);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка импорта карточек");
    } finally {
      setBusy("");
    }
  }

  async function approveCard(card: RawContentCard) {
    setBusy("moderation:" + card.id);
    setMessage("");
    // Сразу убираем из очереди, не дожидаясь перезагрузки списка.
    setPending((items) => items.filter((row) => row.raw.id !== card.id));
    try {
      await api.adminApproveCard(card.id);
      await refreshServerContent();
      await load().catch(() => undefined);
      setMessage(`Карточка опубликована: ${card.title}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка публикации карточки");
      await load().catch(() => undefined);
    } finally {
      setBusy("");
    }
  }

  async function rejectCard(card: RawContentCard) {
    setBusy("moderation:" + card.id);
    setMessage("");
    setPending((items) => items.filter((row) => row.raw.id !== card.id));
    try {
      await api.adminDeleteCard(card.id);
      await load().catch(() => undefined);
      setMessage(`Карточка отклонена: ${card.title}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка отклонения карточки");
      await load().catch(() => undefined);
    } finally {
      setBusy("");
    }
  }

  async function sendTestPush() {
    setBusy("push");
    try {
      const result = await api.adminTestPush(
        "УмЛента",
        "Проверка уведомлений: новая идея уже ждёт в ленте.",
      );
      setMessage(
        `Push отправлен: ${result.sent}, ошибок: ${result.failed}, всего подписок: ${result.total}`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка отправки push");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-notice">
        Серверная часть: аккаунты, синхронизация профиля, централизованные карточки
        и источники, push-уведомления и журнал ошибок клиентов. Локальная админка
        продолжает работать офлайн.
      </div>
      {message && (
        <p className="admin-notice" role="status" aria-live="polite">
          {message}
        </p>
      )}
      {!user && (
        <div className="admin-form">
          <div className="admin-form-head">
            <h2>Вход администратора</h2>
          </div>
          {serverEnabled() ? (
            <>
              <p className="admin-muted">
                Вход в серверную админку выполняется только через GitHub.
              </p>
              <a className="admin-primary github-login" href={githubStartUrl("/admin")}>
                Войти через GitHub
              </a>
            </>
          ) : (
            <p className="admin-muted">
              Сервер не подключён. Откройте админку на задеплоенном сайте с настроенным GitHub OAuth.
            </p>
          )}
        </div>
      )}
      {user && (
        <>
          <div className="admin-card">
            <h2><Database size={20} /> Сервер</h2>
            <p>
              Вы вошли как <strong>{user.email}</strong> ({user.role}).
              {stats && (
                <>
                  {" "}Пользователей: {stats.users}; подписок на push: {stats.pushSubscriptions};
                  карточек на сервере: {stats.publishedCards}; на модерации: {stats.pendingCards ?? 0}; источников: {stats.feedSources};
                  ошибок клиентов: {stats.clientErrors}.
                </>
              )}
            </p>
            <div className="admin-form-actions">
              <button type="button" className="admin-primary" disabled={Boolean(busy)} onClick={() => void publishCards()}>
                <CloudUpload size={16} /> Опубликовать локальные карточки
              </button>
              <button type="button" className="admin-primary" disabled={Boolean(busy)} onClick={() => void publishSources()}>
                <CloudUpload size={16} /> Опубликовать источники
              </button>
              <button type="button" className="admin-ghost" disabled={Boolean(busy)} onClick={() => void pullServer()}>
                <RefreshCw size={15} /> Загрузить каталог с сервера
              </button>
              <button type="button" className="admin-ghost" disabled={Boolean(busy)} onClick={() => void pushCatalogFromServer()}>
                <Database size={15} /> Сохранить серверный каталог локально
              </button>
              <button type="button" className="admin-ghost" disabled={Boolean(busy)} onClick={() => void load().catch(() => setMessage("Сервер недоступен"))}>
                <RefreshCw size={15} /> Обновить статистику
              </button>
              <button type="button" className="admin-ghost" disabled={Boolean(busy)} onClick={() => void runIngest()}>
                <RefreshCw size={15} /> {busy === "ingest" ? "Добавляем карточки…" : "Добавить новые карточки"}
              </button>
              <button type="button" className="admin-ghost" disabled={Boolean(busy)} onClick={() => void sendTestPush()}>
                <Bell size={15} /> Тестовое push-уведомление
              </button>
              <button type="button" className="admin-ghost danger" onClick={() => void signOut()}>
                <LogOut size={15} /> Выйти
              </button>
            </div>
            <p className="admin-muted">
              Локальных правок к публикации: {readAdminContent().cards.length}; скрытых
              базовых: {readAdminContent().deleted.length}; кэш лент: {readFeedCache().length}.
            </p>
          </div>
          <div className="admin-card">
            <h2><CheckCircle2 size={20} /> Карточки на модерации ({pending.length})</h2>
            {!pending.length && (
              <p className="admin-muted">
                Новых карточек на модерации нет. Автоматически добавленные карточки и карточки из источников появляются здесь и не публикуются до одобрения.
              </p>
            )}
            {pending.map((row) => (
              <article className="admin-error-row" key={row.raw.id}>
                <strong>{row.raw.title}</strong>
                <span>
                  {row.raw.category} · {row.raw.type} · {row.raw.source} ·{" "}
                  {row.raw.image?.url
                    ? "иллюстрация: " +
                      (row.raw.image.kind === "stock"
                        ? "фото"
                        : row.raw.image.kind === "ai"
                          ? "AI"
                          : "SVG")
                    : "без иллюстрации"}
                  {row.raw.url ? (
                    <>
                      {" · "}
                      <a href={row.raw.url} target="_blank" rel="noreferrer">
                        источник
                      </a>
                    </>
                  ) : null}
                </span>
                <p className="admin-muted">{row.raw.content}</p>
                <div className="admin-form-actions">
                  <button
                    type="button"
                    className="admin-primary"
                    disabled={Boolean(busy)}
                    onClick={() => void approveCard(row.raw)}
                  >
                    <CheckCircle2 size={15} /> Опубликовать
                  </button>
                  <button
                    type="button"
                    className="admin-ghost danger"
                    disabled={Boolean(busy)}
                    onClick={() => void rejectCard(row.raw)}
                  >
                    Отклонить
                  </button>
                </div>
              </article>
            ))}
          </div>
          <div className="admin-card">
            <h2><Bell size={20} /> Последние ошибки клиентов ({errors.length})</h2>
            {!errors.length && <p className="admin-muted">Ошибок пока нет.</p>}
            {errors.map((error) => (
              <article className="admin-error-row" key={error.id}>
                <strong>{error.message}</strong>
                <span>
                  {new Date(error.created_at).toLocaleString("ru-RU")}
                  {error.url ? " · " + error.url : ""}
                </span>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
