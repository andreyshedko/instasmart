import { api } from "./api";

const QUEUE_KEY = "curious.errorQueue";
const MAX_QUEUE = 20;

interface QueuedError {
  message: string;
  stack?: string;
  url?: string;
  context?: Record<string, unknown>;
  at: number;
}

function readQueue(): QueuedError[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedError[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
  } catch {
    /* ignore quota errors */
  }
}

let flushing = false;

export async function flushErrors() {
  if (flushing || typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queue = readQueue();
  if (!queue.length) return;
  flushing = true;
  const remaining: QueuedError[] = [];
  for (const item of queue) {
    try {
      await api.postError({
        message: item.message,
        stack: item.stack,
        url: item.url,
        context: { ...(item.context ?? {}), clientAt: item.at },
      });
    } catch (error) {
      const status =
        error && typeof error === "object" && "status" in error
          ? Number(error.status)
          : 0;
      // Drop permanently rejected payloads; keep retrying network failures.
      if (status === 0 || status >= 500) remaining.push(item);
    }
  }
  writeQueue(remaining);
  flushing = false;
}

export function reportError(error: unknown, context?: Record<string, unknown>) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Неизвестная ошибка";
  if (!message) return;
  const stack = error instanceof Error ? error.stack : undefined;
  const queue = readQueue();
  queue.push({
    message: message.slice(0, 2000),
    ...(stack ? { stack: stack.slice(0, 8000) } : {}),
    url: typeof location !== "undefined" ? location.href : undefined,
    ...(context ? { context } : {}),
    at: Date.now(),
  });
  writeQueue(queue);
  void flushErrors();
}

export function initMonitoring() {
  if (typeof window === "undefined") return;
  window.addEventListener("error", (event) => {
    if (!event.message) return;
    reportError(event.error ?? event.message, { kind: "window", source: event.filename });
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportError(event.reason, { kind: "promise" });
  });
  window.addEventListener("online", () => void flushErrors());
  setTimeout(() => void flushErrors(), 4000);
}
