import { t } from "./i18n.js";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "./dialog.js";
import { usePreference } from "./preferences.js";
export interface Page { id: string; label: string; fixed?: boolean }
interface Layout { order: string[]; hidden: string[] }
function layout(raw: string): Layout {
  try { const value = JSON.parse(raw) as Partial<Layout>; const normalize = (items: string[]) => items.map(id => id === "sources" ? "source" : id); const strings = (items: unknown): items is string[] => Array.isArray(items) && items.every(item => typeof item === "string"); return { order: strings(value.order) ? normalize(value.order) : [], hidden: strings(value.hidden) ? normalize(value.hidden) : [] }; } catch { return { order: [], hidden: [] }; }
}
export function useNavigation(pages: Page[], initial: string, prefix = "") {
  const [raw, save] = usePreference("octoooo.pages", "{}"), config = layout(raw);
  const ordered = [...new Set([...config.order, ...pages.map(page => page.id)])].flatMap(id => { const page = pages.find(page => page.id === id); return page ? [page] : []; });
  const visible = ordered.filter(page => page.fixed || !config.hidden.includes(page.id));
  const hash = () => location.hash.startsWith(`#${prefix}`) ? location.hash.slice(prefix.length + 1) : "";
  const [view, setView] = useState(() => pages.some(page => page.id === hash()) ? hash() : initial);
  const go = (id: string) => { if (!visible.some(page => page.id === id)) return; setView(id); history.replaceState(null, "", `#${prefix}${id}`); const origin = document.activeElement; requestAnimationFrame(() => { if ((document.activeElement === origin || document.activeElement === document.body) && !document.querySelector("dialog[open]")) document.getElementById("main")?.focus(); }); };
  useEffect(() => { if (!visible.some(page => page.id === view)) setView(visible[0]?.id ?? initial); }, [raw, view, pages, initial]);
  useEffect(() => { const change = () => { const id = location.hash.startsWith(`#${prefix}`) ? location.hash.slice(prefix.length + 1) : ""; if (visible.some(page => page.id === id)) setView(id); }; window.addEventListener("hashchange", change); return () => window.removeEventListener("hashchange", change); }, [raw, pages]);
  const hide = (id: string, hidden: boolean) => { if (pages.find(page => page.id === id)?.fixed) return; save(JSON.stringify({ ...config, hidden: hidden ? [...new Set([...config.hidden, id])] : config.hidden.filter(item => item !== id) })); };
  const move = (id: string, offset: number) => { const order = ordered.map(page => page.id), from = order.indexOf(id), to = from + offset; if (from < 0 || to < 0 || to >= order.length) return; [order[from], order[to]] = [order[to]!, order[from]!]; save(JSON.stringify({ ...config, order: [...order, ...config.order.filter(key => !order.includes(key))] })); };
  return { view, go, visible, ordered, hidden: config.hidden, hide, move };
}
export type NavigationState = ReturnType<typeof useNavigation>;
export function Navigation({ state }: { state: NavigationState }) {
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = selected.current, nav = button?.parentElement;
    if (!button || !nav) return;
    const reveal = () => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      const item = button.getBoundingClientRect(), bounds = nav.getBoundingClientRect();
      if (item.left < bounds.left) nav.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) nav.scrollLeft += item.right - bounds.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal); observer.observe(nav);
    return () => observer.disconnect();
  }, [state.view, state.visible.length]);
  return <>{state.visible.map(page => <button ref={state.view === page.id ? selected : undefined} key={page.id} data-nav={page.id} className="btn" aria-pressed={state.view === page.id} onClick={() => state.go(page.id)}>{page.label}</button>)}</>; }
export function NavigationSettings({ state }: { state: NavigationState }) {
  return <fieldset><legend>{t("shared.navigation.message001")}</legend>{state.ordered.map((page, index) => <div className="setting-row" key={page.id}><label><input type="checkbox" checked={page.fixed || !state.hidden.includes(page.id)} disabled={page.fixed} onChange={event => state.hide(page.id, !event.target.checked)} />{t("shared.navigation.message002")}{page.label}</label><div className="action-row"><button className="btn" disabled={index === 0} aria-label={t("shared.navigation.message003", { p0: page.label })} onClick={() => state.move(page.id, -1)}>{t("shared.navigation.message004")}</button><button className="btn" disabled={index === state.ordered.length - 1} aria-label={t("shared.navigation.message005", { p0: page.label })} onClick={() => state.move(page.id, 1)}>{t("shared.navigation.message006")}</button></div></div>)}</fieldset>;
}
export function SearchPalette({ pages, select, activities = [], openActivity }: { pages: Page[]; select(id: string): void; activities?: Array<{ id: string; title: string; body: string }>; openActivity?(id: string): void }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  useEffect(() => { const key = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setQuery(""); setOpen(value => !value); } }; document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key); }, []);
  const needle = query.trim().toLowerCase(), matches = needle ? activities.filter(row => `${row.title}\n${row.body}`.toLowerCase().includes(needle)).slice(0, 8) : [];
  return <><button className="btn" onClick={() => { setQuery(""); setOpen(true); }}>{t("shared.navigation.message007")}</button>{open ? <Dialog title={t("shared.navigation.message008")} close={() => setOpen(false)}><label>{t("shared.navigation.message009")}<input data-autofocus aria-label={t("shared.navigation.message010")} value={query} onChange={event => setQuery(event.target.value)} /></label><ul>{pages.filter(page => !needle || page.label.toLowerCase().includes(needle)).map(page => <li key={`page:${page.id}`}><button className="btn" onClick={() => { setOpen(false); select(page.id); }}>{page.label}</button></li>)}{matches.map(row => <li key={`activity:${row.id}`}><button className="btn" onClick={() => { setOpen(false); openActivity?.(row.id); }}>{row.title}</button></li>)}</ul></Dialog> : null}</>;
}
