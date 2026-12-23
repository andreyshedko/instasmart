import { useState, type FormEvent } from "react";
import { ArrowLeft, KeyRound } from "lucide-react";
import { api } from "./api";

export default function ResetPasswordPage() {
  const token = new URLSearchParams(location.search).get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setMessage("Пароль должен быть не короче 8 символов");
      return;
    }
    if (password !== confirm) {
      setMessage("Пароли не совпадают");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось сменить пароль");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="legal-page">
      <a className="legal-back" href="/">
        <ArrowLeft size={18} /> На главную
      </a>
      <article>
        <p className="legal-eyebrow">Любопытно · аккаунт</p>
        <h1>Новый пароль</h1>
        {!token ? (
          <p className="admin-error">В ссылке нет токена восстановления. Запросите новую ссылку в настройках.</p>
        ) : done ? (
          <>
            <p>Пароль изменён. Все старые сессии завершены.</p>
            <p><a href="/">Вернуться в приложение</a></p>
          </>
        ) : (
          <form className="admin-form" onSubmit={submit}>
            {message && <p className="admin-error" role="alert">{message}</p>}
            <label>
              <span>Новый пароль</span>
              <input
                className="name"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <label>
              <span>Повторите пароль</span>
              <input
                className="name"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                required
              />
            </label>
            <div className="admin-form-actions">
              <button type="submit" className="admin-primary" disabled={busy}>
                <KeyRound size={16} /> {busy ? "Сохраняем…" : "Сменить пароль"}
              </button>
            </div>
          </form>
        )}
      </article>
    </main>
  );
}
