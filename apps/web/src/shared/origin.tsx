import { t } from "./i18n.js";
import { useEffect, useState, type ReactNode } from "react";

export async function prepareWebOrigin(product: "device" | "owner"): Promise<"ready" | "reload"> {
  sessionStorage.removeItem("octoooo.ownerToken");
  localStorage.removeItem("octoooo.ownerToken");
  if (!("serviceWorker" in navigator)) return "ready";
  const obsolete = (script: string): boolean => {
    const url = new URL(script);
    // The current device worker intercepts an exact static-shell allowlist only.
    // Owner may share the gateway origin; visiting it must not destroy device offline support.
    return url.origin === location.origin && url.pathname === "/sw.js";
  };
  const controlled = navigator.serviceWorker.controller && obsolete(navigator.serviceWorker.controller.scriptURL);
  for (const registration of await navigator.serviceWorker.getRegistrations()) {
    if ([registration.active, registration.waiting, registration.installing].some(worker => worker && obsolete(worker.scriptURL))) {
      if (!await registration.unregister()) throw Error(t("shared.origin.message001"));
    }
  }
  if ("caches" in window) for (const key of await caches.keys()) {
    if (key.startsWith("octoooo-shell-")) await caches.delete(key);
  }
  if (controlled) return "reload";
  if (product === "device" && import.meta.env.PROD) {
    await navigator.serviceWorker.register(new URL("anyvia-device-sw.js", document.baseURI), { updateViaCache: "none" });
  }
  return "ready";
}
export function OriginBoundary({ product, children }: { product: "device" | "owner"; children: ReactNode }) {
  const [state, setState] = useState("preparing"), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void prepareWebOrigin(product).then(result => {
      if (!live) return;
      if (result === "reload") { location.reload(); return; }
      setState("ready");
    }).catch(error => { if (live) { setError(error instanceof Error ? error.message : t("shared.origin.message002")); setState("failed"); } });
    return () => { live = false; };
  }, [product]);
  return state === "ready" ? children : <main className="connect-panel"><h1>{t("shared.origin.message003")}</h1>{state === "failed" ? <><p role="alert">{error}</p><button className="btn" onClick={() => location.reload()}>{t("shared.origin.message004")}</button></> : <p role="status">{t("shared.origin.message005")}</p>}</main>;
}
