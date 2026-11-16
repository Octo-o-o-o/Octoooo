interface DesktopBridge { takeOwnerToken(): string; reset(): void; openSettings?(): void; openFullPanel?(): void; updateHeader?(value: {status?: string; search?: "pages" | "device" | false; title?: string}): void; searchClosed?(returnFocus: boolean): void }
declare global { interface Window { __ANYVIA_DESKTOP_BRIDGE__?: DesktopBridge; __ANYVIA_PAIRING_ADDRESS__?: string } }
/** Native bootstrap is injected only after instance verification into the exact Owner main frame. */
export function desktopBridge(): DesktopBridge | undefined {
  return (location.protocol === "http:" || location.protocol === "https:") && location.hostname === "127.0.0.1" && location.pathname === "/owner" && window.top === window ? window.__ANYVIA_DESKTOP_BRIDGE__ : undefined;
}
export function gatewayMeta(): string { return document.querySelector<HTMLMetaElement>('meta[name="anyvia-gateway"]')?.content ?? (document.querySelector('meta[name="anyvia-embedded-gateway"]') ? location.origin : ""); }
