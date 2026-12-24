import { api } from "./api";

function urlBase64ToUint8Array(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function getPushStatus(): Promise<
  "unsupported" | "denied" | "enabled" | "disabled"
> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    return subscription ? "enabled" : "disabled";
  } catch {
    return "disabled";
  }
}

export async function enablePush() {
  if (!pushSupported()) throw Error("Браузер не поддерживает push-уведомления");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw Error("Уведомления запрещены в настройках браузера");
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration)
    throw Error("Service worker ещё не готов. Обновите страницу и попробуйте снова.");
  const { publicKey } = await api.pushPublicKey();
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));
  await api.subscribePush(subscription.toJSON());
  return subscription.endpoint;
}

export async function disablePush() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await api.unsubscribePush(endpoint);
  } finally {
    await subscription.unsubscribe().catch(() => false);
  }
}
