import { useEffect, useRef, useState } from "react";
import { usePreference } from "../shared/preferences.js";
import type { Page, NavigationState } from "../shared/navigation.js";

type Layout = { order: string[]; hidden: string[] };
function parse(raw: string): Layout {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return { order: [], hidden: [] };
    const strings = (items: unknown): string[] => Array.isArray(items) ? items.filter((x): x is string => typeof x === "string").map(x => x === "sources" ? "source" : x) : [];
    return { order: strings((value as Layout).order), hidden: strings((value as Layout).hidden) };
  } catch { return { order: [], hidden: [] }; }
}

/** Navigation metadata is never authorization or a decrypted-page cache.
 * Nested domain history entries remain untouched; their own popstate listeners
 * own detail restoration and proof cancellation. */
export function useOwnerNavigation(pages: Page[], initial: string, authenticated: boolean): NavigationState {
  const [raw, save] = usePreference("octoooo.pages", "{}");
  const config = parse(raw);
  const ordered = [...new Set([...config.order, ...pages.map(p => p.id)])].flatMap(id => {
    const page = pages.find(p => p.id === id); return page ? [page] : [];
  });
  const visible = ordered.filter(p => p.fixed || !config.hidden.includes(p.id));
  const current = useRef({ visible, initial }); current.current = { visible, initial };
  const read = () => {
    const hash = location.hash;
    const id = /^#mcp-consent=[a-f0-9-]{36}$/.test(hash) ? "mcp" : hash.startsWith("#d-") ? "device" : hash.startsWith("#o-") ? hash.slice(3) : "";
    return current.current.visible.some(p => p.id === id) ? id : null;
  };
  const [view, setView] = useState(() => read() ?? initial);
  const selected = useRef(view); selected.current = view;
  const scope = useRef(crypto.randomUUID());
  useEffect(() => { scope.current = crypto.randomUUID(); }, [authenticated]);
  useEffect(() => {
    const changed = () => {
      // No push/replace here: browser emits popstate plus hashchange for one
      // traversal, and child history must not be overwritten on either event.
      const id = read();
      setView(id ?? (current.current.visible.some(p => p.id === current.current.initial) ? current.current.initial : current.current.visible[0]?.id ?? current.current.initial));
    };
    window.addEventListener("popstate", changed); window.addEventListener("hashchange", changed);
    return () => { window.removeEventListener("popstate", changed); window.removeEventListener("hashchange", changed); };
  }, []);
  useEffect(() => {
    if (!visible.some(p => p.id === view)) setView(visible.some(p => p.id === initial) ? initial : visible[0]?.id ?? initial);
  }, [raw, view, pages, initial]);
  const go = (id: string) => {
    if (!current.current.visible.some(p => p.id === id)) return;
    if (selected.current !== id || location.hash !== `#o-${id}`) {
      // A fresh record contains only whitelisted view + random local scope.
      // Never copy arbitrary foreign history.state fields.
      const metadata = { anyviaOwnerNavigation: scope.current, view: id };
      if (id === "mcp" && /^#mcp-consent=[a-f0-9-]{36}$/.test(location.hash)) history.replaceState(metadata, "", `#o-${id}`);
      else history.pushState(metadata, "", `#o-${id}`);
    }
    selected.current = id; setView(id);
    const origin = document.activeElement;
    requestAnimationFrame(() => {
      if ((document.activeElement === origin || document.activeElement === document.body) && !document.querySelector("dialog[open]")) {
        const main=document.getElementById("main");main?.focus({preventScroll:true});
        // Keep the desktop header visible; on a stacked layout bring the
        // selected content past the navigation without centering a tall main.
        if(innerWidth>=960)window.scrollTo(0,0);else main?.scrollIntoView({block:"start"});
      }
    });
  };
  const hide = (id: string, hidden: boolean) => {
    if (pages.find(p => p.id === id)?.fixed) return;
    save(JSON.stringify({ ...config, hidden: hidden ? [...new Set([...config.hidden, id])] : config.hidden.filter(x => x !== id) }));
  };
  const move = (id: string, offset: number) => {
    const order = ordered.map(p => p.id), from = order.indexOf(id), to = from + offset;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to]!, order[from]!];
    save(JSON.stringify({ ...config, order: [...order, ...config.order.filter(x => !order.includes(x))] }));
  };
  return { view, go, visible, ordered, hidden: config.hidden, hide, move };
}
