import { useEffect, useState } from "react";
import { Bell, CloudUpload, Database, LogIn, LogOut, RefreshCw } from "lucide-react";
import { api, ApiError, getToken, setToken, type ApiUser } from "./api";
import { notifyAuthChange } from "./cloudSync";
import { readAdminContent, readFeedCache } from "./localContent";
import { readFeedSources } from "./feed";
import { refreshServerContent } from "./serverContent";

interface Stats {
  users: number;
  pushSubscriptions: number;
  clientErrors: number;
  cardOverrides: number;
  feedSources: number;
  publishedCards: number;
}

interface ErrorRow {
  id: string;
  message: string;
  url: string | null;
  created_at: string;
}

export function AdminServerPanel() {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [errors, setErrors] = useState<ErrorRow[]>([]);

  async function load() {
    const me = await api.me();
    setUser(me.user);
    if (me.user.role !== "admin") {
      setMessage("Этот аккаунт не является администратором");
      return;
    }
    const [nextStats, nextErrors] = await Promise.all([
      api.adminStats(),
      api.adminErrors(),
    ]);
    setStats(nextStats);
    setErrors(nextErrors.slice(0, 20));
  }

  useEffect(() => {
    if (!getToken()) return;
    void load().catch(() => undefined);
  }, []);

  async function signIn() {
    setBusy("login");
    setMessage("");
    try {
      const result = await api.login(email.trim(), password);
      setToken(result.token);
      notifyAuthChange();
      setPassword("");
      await load();
      setMessage("Вход выполнен");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Не удалось войти");
    } finally {
      setBusy("");
    }
  }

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

  async function sendTestPush() {
    setBusy("push");
    try {
      const result = await api.adminTestPush(
        "Любопытно",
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
      {!user && (
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            void signIn();
          }}
        >
          <div className="admin-form-head">
            <h2>Вход администратора</h2>
          </div>
          <div className="admin-grid">
            <label>
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              <span>Пароль</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
          </div>
          <div className="admin-form-actions">
            <button type="submit" className="admin-primary" disabled={busy === "login"}>
              <LogIn size={16} /> {busy === "login" ? "Входим…" : "Войти"}
            </button>
          </div>
        </form>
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
                  карточек на сервере: {stats.publishedCards}; источников: {stats.feedSources};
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
      {message && (
        <p className="admin-notice" role="status" aria-live="polite">
          {message}
        </p>
      )}
    </section>
  );
}
