declare global {
  interface Window {
    Capacitor?: { isNativePlatform?: () => boolean };
  }
}

export const PUBLIC_APP_URL = (
  import.meta.env.VITE_APP_URL || "https://umlenta.app"
).replace(/\/$/, "");

export function isNativeApp() {
  if (typeof window === "undefined") return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  const { protocol, hostname } = window.location;
  return protocol === "capacitor:" || (protocol === "https:" && hostname === "localhost");
}

export function publicOrigin() {
  return isNativeApp() ? PUBLIC_APP_URL : window.location.origin;
}

export function assetUrl(path: string) {
  return isNativeApp() ? PUBLIC_APP_URL + path : path;
}

export async function initNativeDeepLinks() {
  if (!isNativeApp()) return;
  try {
    const { App } = await import("@capacitor/app");
    const open = (value: string | null | undefined) => {
      if (!value) return;
      try {
        const target = new URL(value);
        if (target.origin !== PUBLIC_APP_URL) return;
        const path = target.pathname + target.search + target.hash;
        if (path !== "/") window.location.assign(path);
      } catch {
        /* Ignore malformed or non-web URLs. */
      }
    };
    await App.addListener("appUrlOpen", ({ url }) => open(url));
    const launch = await App.getLaunchUrl().catch(() => null);
    open(launch?.url);
  } catch {
    /* Deep links are optional in the native shell. */
  }
}
