"use client";

import { useEffect, useSyncExternalStore } from "react";

type Platform = "ios" | "android" | "other";
const noop = () => () => {};

function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

/** Anonymous counts only: which pet link, what was tapped, which phone type. */
function send(petId: string, action: string) {
  try {
    const shareId = new URLSearchParams(location.search).get("s") ?? "";
    const body = JSON.stringify({ petId, action, platform: platform(), shareId });
    if (!navigator.sendBeacon?.("/api/public/share-event", new Blob([body], { type: "application/json" }))) {
      fetch("/api/public/share-event", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
    }
  } catch {}
}

export function ViewBeacon({ petId }: { petId: string }) {
  useEffect(() => send(petId, "viewed"), [petId]);
  return null;
}

export function ShareActions(props: { petId: string; app: string; ios: string; android: string; openLabel: string }) {
  const os = useSyncExternalStore(noop, platform, () => "other" as Platform);
  const shareId = useSyncExternalStore(noop, () => new URLSearchParams(location.search).get("s") ?? "", () => "");
  const tag = shareId && /^[a-z0-9]{4,16}$/.test(shareId) ? `${props.petId}.${shareId}` : props.petId;
  const android = `${props.android}&referrer=${encodeURIComponent(`utm_source=pet_share&utm_medium=share_link&utm_content=${tag}`)}`;
  const app = props.app.includes("?") && shareId ? `${props.app}&s=${encodeURIComponent(shareId)}` : props.app;
  const store = os === "android" ? android : props.ios;

  // Tries the app; if the page is still showing a moment later, the app is not
  // installed, so go to the store instead.
  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    send(props.petId, "open_app");
    const started = Date.now();
    window.location.href = app;
    setTimeout(() => {
      if (document.visibilityState === "visible" && Date.now() - started < 3000 && os !== "other") {
        send(props.petId, "store_fallback");
        window.location.href = store;
      }
    }, 1600);
  };

  return (
    <div className="pf-actions">
      {os !== "other" && (
        <a className="pf-btn pf-primary" href={app} onClick={open}>{props.openLabel}</a>
      )}
      {os !== "android" && (
        <a className={`pf-btn ${os === "other" ? "pf-primary" : "pf-secondary"}`} href={props.ios} onClick={() => send(props.petId, "store_ios")}>
          Get Pet Finder for iPhone
        </a>
      )}
      {os !== "ios" && (
        <a className="pf-btn pf-secondary" href={android} onClick={() => send(props.petId, "store_android")}>
          Get Pet Finder for Android
        </a>
      )}
      {os !== "other" && <p className="pf-hint">New to Pet Finder? The button takes you to the store first.</p>}
    </div>
  );
}
