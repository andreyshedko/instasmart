import { useEffect, useState } from "react";

/**
 * Registers the production service worker and exposes an update prompt when a
 * new worker takes control over an already loaded page (not on first install).
 */
export function useServiceWorkerUpdate() {
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let cancelled = false;
    const onChange = () => {
      if (hadController && !cancelled) setUpdateReady(true);
    };
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    const register = () => {
      navigator.serviceWorker
        .register("/sw.js?v=2", { updateViaCache: "none" })
        .then((registration) => {
          if (!cancelled && registration.waiting && hadController)
            setUpdateReady(true);
        })
        .catch(() => {
          /* The app remains usable without offline caching. */
        });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
      window.removeEventListener("load", register);
    };
  }, []);
  return {
    updateReady,
    applyUpdate: () => location.reload(),
    dismiss: () => setUpdateReady(false),
  };
}
