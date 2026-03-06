"use client";

import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
};

const INSTALL_DISMISS_KEY = "fetchvid_pwa_dismissed";

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

export default function PwaRegister() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(true);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (!("serviceWorker" in navigator)) {
      return;
    }

    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => {
          registration.unregister();
        });
      });
      return;
    }

    const registerServiceWorker = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    };

    if (document.readyState === "complete") {
      registerServiceWorker();
      return;
    }

    window.addEventListener("load", registerServiceWorker);
    return () => {
      window.removeEventListener("load", registerServiceWorker);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (process.env.NODE_ENV !== "production") {
      return;
    }

    const onBeforeInstallPrompt = (event: Event) => {
      const dismissed = window.localStorage.getItem(INSTALL_DISMISS_KEY) === "1";
      if (dismissed || isStandaloneMode()) {
        return;
      }

      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setHidden(false);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setHidden(true);
      window.localStorage.removeItem(INSTALL_DISMISS_KEY);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt as EventListener);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt as EventListener);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (!deferredPrompt || installing) {
      return;
    }

    setInstalling(true);
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    setHidden(choice.outcome !== "accepted");
    setInstalling(false);
  }

  function handleDismissClick() {
    setHidden(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(INSTALL_DISMISS_KEY, "1");
    }
  }

  if (!deferredPrompt || hidden || isStandaloneMode()) {
    return null;
  }

  return (
    <aside aria-live="polite" className="pwa-install-banner">
      <div className="pwa-install-content">
        <p className="pwa-install-title">Install fetchVid app</p>
        <p className="pwa-install-text">Use fetchVid from your home screen for faster access.</p>
      </div>
      <div className="pwa-install-actions">
        <button className="pwa-install-btn" onClick={handleInstallClick} type="button">
          {installing ? "Preparing..." : "Install"}
        </button>
        <button className="pwa-dismiss-btn" onClick={handleDismissClick} type="button">
          Later
        </button>
      </div>
    </aside>
  );
}
