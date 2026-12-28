import { useEffect, useState } from "react";
import { Bell, Cloud, Download, LogIn, LogOut, RefreshCw, Smartphone } from "lucide-react";
import { api, serverEnabled, socialStartUrl, type ApiUser, type SocialProvider } from "./api";
import {
  clearOAuthNotice,
  currentUser,
  getOAuthNotice,
  getSyncInfo,
  loginUser,
  logoutUser,
  deleteAccount,
  onAuthChange,
  registerUser,
  syncProfileNow,
} from "./cloudSync";
import { disablePush, enablePush, getPushStatus } from "./push";
import { useInstallPrompt } from "./installPrompt";
import { isNativeApp } from "./native";

export function AccountPanel() {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(() => getOAuthNotice());
  const [providers, setProviders] = useState<SocialProvider[]>([]);
  const [sync, setSync] = useState(getSyncInfo());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [pushStatus, setPushStatus] = useState<
    "unsupported" | "denied" | "enabled" | "disabled"
  >("disabled");
  const install = useInstallPrompt();

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(location.search);
    if (params.get("email") === "verified") {
      setMessage("Email подтверждён");
      params.delete("email");
      history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params.toString() : ""));
    }
    const refresh = async () => {
      const next = await currentUser();
      if (!cancelled) {
        setUser(next);
        setSync(getSyncInfo());
      }
    };
    void refresh();
    void getPushStatus().then((status) => {
      if (!cancelled) setPushStatus(status);
    });
    if (serverEnabled()) {
      void api
        .socialProviders()
        .then((result) => {
          if (!cancelled) setProviders(result.providers ?? []);
        })
        .catch(() => {});
    }
    const unsubscribe = onAuthChange(() => {
      setSync(getSyncInfo());
      void currentUser().then((next) => {
        if (!cancelled) {
          setUser(next);
          if (next && getOAuthNotice()) setMessage(getOAuthNotice());
        }
      });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function submit(mode: "login" | "register") {
    clearOAuthNotice();
    if (!email.trim() || password.length < 8) {
      setMessage("Введите email и пароль не короче 8 символов");
      return;
    }
    setBusy(mode);
    setMessage("");
    try {
      if (mode === "login") await loginUser(email.trim(), password);
      else await registerUser(email.trim(), password);
      setPassword("");
      setUser(await currentUser());
      setMessage(mode === "login" ? "Вы вошли и синхронизировали профиль" : "Аккаунт создан, профиль сохранён");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось войти");
    } finally {
      setBusy("");
      setSync(getSyncInfo());
    }
  }

  async function syncNow() {
    setBusy("sync");
    setMessage("");
    try {
      const result = await syncProfileNow();
      setMessage(result ? "Профиль синхронизирован" : "Синхронизация уже выполняется");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка синхронизации");
    } finally {
      setBusy("");
      setSync(getSyncInfo());
    }
  }

  async function signOut() {
    await logoutUser();
    setUser(null);
    setMessage("Вы вышли из аккаунта. Локальные данные остались на устройстве.");
  }

  async function turnOffPush() {
    setBusy("push");
    setMessage("");
    try {
      await disablePush();
      setPushStatus("disabled");
      setMessage("Уведомления отключены на этом устройстве");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось отключить уведомления");
    } finally {
      setBusy("");
    }
  }

  async function turnOnPush() {
    setBusy("push");
    setMessage("");
    try {
      await enablePush();
      setPushStatus("enabled");
      setMessage("Уведомления включены");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось включить уведомления");
      setPushStatus(await getPushStatus());
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="account-panel">
      <h3><Cloud size={18} /> Аккаунт и синхронизация</h3>
      {user ? (
        <>
          <p className="account-status">
            Вы вошли как <strong>{user.name || user.email}</strong>
            {user.name ? ` (${user.email})` : ""}
            {user.role === "admin" ? " (администратор)" : ""}.
          </p>
          <p className="account-status">
            {sync.syncing
              ? "Синхронизация…"
              : sync.lastSyncError
                ? "Ошибка: " + sync.lastSyncError
                : sync.lastSyncAt
                  ? "Последняя синхронизация: " + new Date(sync.lastSyncAt).toLocaleTimeString("ru-RU")
                  : "Синхронизация ещё не выполнялась."}
          </p>
          <div className="account-actions">
            <button
              type="button"
              className="pill"
              disabled={busy === "sync" || sync.syncing}
              onClick={() => void syncNow()}
            >
              <RefreshCw size={15} /> Синхронизировать сейчас
            </button>
            <button type="button" className="pill" onClick={() => void signOut()}>
              <LogOut size={15} /> Выйти
            </button>
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  className="pill"
                  onClick={() => {
                    void deleteAccount()
                      .then(() => {
                        setUser(null);
                        setConfirmDelete(false);
                        setMessage("Аккаунт и серверный профиль удалены. Локальные данные остались на устройстве.");
                      })
                      .catch((error) =>
                        setMessage(error instanceof Error ? error.message : "Не удалось удалить аккаунт"),
                      );
                  }}
                >
                  Подтвердить удаление аккаунта
                </button>
                <button type="button" className="pill" onClick={() => setConfirmDelete(false)}>
                  Отмена
                </button>
              </>
            ) : (
              <button type="button" className="pill" onClick={() => setConfirmDelete(true)}>
                Удалить аккаунт
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="account-status">
            Приложение работает без регистрации. Аккаунт нужен только для
            синхронизации сохранений, коллекций и истории между устройствами.
          </p>
          <div className="account-form">
            <input
              className="name"
              type="email"
              aria-label="Email для аккаунта"
              placeholder="email@example.com"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <input
              className="name"
              type="password"
              aria-label="Пароль для аккаунта"
              placeholder="Пароль (минимум 8 символов)"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <div className="account-actions">
              <button
                type="button"
                className="pill"
                disabled={Boolean(busy)}
                onClick={() => void submit("login")}
              >
                <LogIn size={15} /> {busy === "login" ? "Входим…" : "Войти"}
              </button>
              <button
                type="button"
                className="pill"
                disabled={Boolean(busy)}
                onClick={() => void submit("register")}
              >
                {busy === "register" ? "Создаём…" : "Создать аккаунт"}
              </button>
              {forgot ? (
                <button
                  type="button"
                  className="pill"
                  disabled={Boolean(busy) || !email.trim()}
                  onClick={() => {
                    setBusy("forgot");
                    setMessage("");
                    void api
                      .forgotPassword(email.trim())
                      .then(() => setMessage("Если такой email зарегистрирован, мы отправили ссылку для смены пароля."))
                      .catch((error) => setMessage(error instanceof Error ? error.message : "Не удалось отправить запрос"))
                      .finally(() => setBusy(""));
                  }}
                >
                  {busy === "forgot" ? "Отправляем…" : "Отправить ссылку"}
                </button>
              ) : (
                <button type="button" className="pill" onClick={() => setForgot(true)}>
                  Забыли пароль?
                </button>
              )}
            </div>
            {forgot && (
              <p className="account-status">
                Укажите email выше и нажмите «Отправить ссылку» — придёт письмо со
                ссылкой на смену пароля (если отправка писем настроена на сервере).
              </p>
            )}
          </div>
          {providers.length > 0 && !isNativeApp() && (
            <div className="account-social">
              <p className="account-status">Или войдите через соцсеть:</p>
              <div className="account-actions">
                {providers.map((provider) => (
                  <a
                    key={provider.id}
                    className={"pill social-login social-" + provider.id}
                    href={socialStartUrl(provider.id, "/")}
                  >
                    {provider.label}
                  </a>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <h3><Bell size={18} /> Уведомления</h3>
      {pushStatus === "unsupported" && (
        <p className="account-status">Браузер не поддерживает push-уведомления.</p>
      )}
      {pushStatus === "denied" && (
        <p className="account-status">Уведомления запрещены в настройках браузера.</p>
      )}
      {pushStatus === "enabled" && (
        <>
          <p className="account-status">Push-уведомления включены на этом устройстве.</p>
          <button
            type="button"
            className="pill"
            disabled={busy === "push"}
            onClick={() => void turnOffPush()}
          >
            <Bell size={15} /> Отключить уведомления
          </button>
        </>
      )}
      {(pushStatus === "disabled" || pushStatus === "enabled" || pushStatus === "denied") &&
        pushStatus !== "enabled" &&
        pushStatus !== "denied" && (
          <button
            type="button"
            className="pill"
            disabled={busy === "push"}
            onClick={() => void turnOnPush()}
          >
            <Bell size={15} /> {busy === "push" ? "Включаем…" : "Включить уведомления"}
          </button>
        )}

      <h3><Smartphone size={18} /> Установка приложения</h3>
      {install.installed ? (
        <p className="account-status">Приложение уже открыто как установленное.</p>
      ) : install.canInstall ? (
        <button
          type="button"
          className="pill"
          onClick={() => void install.promptInstall()}
        >
          <Download size={15} /> Установить приложение
        </button>
      ) : install.ios ? (
        <p className="account-status">
          На iPhone: откройте Safari → «Поделиться» → «На экран „Домой“».
        </p>
      ) : (
        <p className="account-status">
          В меню браузера выберите «Установить приложение» или «Добавить на
          главный экран».
        </p>
      )}
      {message && (
        <p className="account-message" role="status" aria-live="polite">
          {message}
        </p>
      )}
    </div>
  );
}
