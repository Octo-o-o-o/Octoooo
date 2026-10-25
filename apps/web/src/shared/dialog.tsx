import { t } from "./i18n.js";
import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
export function Dialog({ title, close, children, restoreFocus=true }: { title: string; close(): void; children: ReactNode; restoreFocus?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useId();
  useLayoutEffect(() => { const target = dialog.current!, origin = document.activeElement; target.showModal(); target.querySelector<HTMLElement>("[data-autofocus]")?.focus(); return () => { target.close(); if (restoreFocus && origin instanceof HTMLElement && origin.isConnected) origin.focus(); }; }, []);
  return <dialog ref={dialog} className="product-dialog" aria-labelledby={heading} onCancel={event => { event.preventDefault(); close(); }}><div className="dialog-header"><h2 id={heading}>{title}</h2><button className="btn" onClick={close}>{t("shared.dialog.message001")}</button></div>{children}</dialog>;
}
