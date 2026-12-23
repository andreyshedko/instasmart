import { Component, type ReactNode } from "react";
import { reportError } from "./monitoring";

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    reportError(error, {
      kind: "react-boundary",
      componentStack: info.componentStack ?? "",
    });
  }

  render() {
    if (this.state.failed)
      return (
        <div className="fatal-error" role="alert">
          <h1>Что-то пошло не так</h1>
          <p>
            Приложение столкнулось с ошибкой. Попробуйте обновить страницу — ваши
            сохранения и настройки останутся на устройстве.
          </p>
          <button type="button" className="pill" onClick={() => location.reload()}>
            Обновить страницу
          </button>
        </div>
      );
    return this.props.children;
  }
}
