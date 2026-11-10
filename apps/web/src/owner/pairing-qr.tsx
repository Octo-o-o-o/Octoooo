import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { t } from "../shared/i18n.js";
import { desktopBridge } from "../shared/desktop.js";

/** QR carries only the device-facing address. Pairing still requires owner approval. */
export function pairingQrAddress(input: string): string | null {
  if (!input || input.length > 512 || input !== input.trim() || /[?#]/u.test(input)) return null;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/u, "");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
        host === "localhost" || host === "[::1]" || host === "0.0.0.0" || host.startsWith("127.")) return null;
    return url.origin + "/";
  } catch { return null; }
}

export function PairingQr({ gatewayAddress }: { gatewayAddress: string }) {
  function nativeAddress(): string | null { return desktopBridge() ? pairingQrAddress(window.__ANYVIA_PAIRING_ADDRESS__ ?? "") : null; }
  const [address, setAddress] = useState(() => nativeAddress() ?? pairingQrAddress(gatewayAddress) ?? "");
  useEffect(() => {
    const offer = () => { const value = nativeAddress(); if (value) setAddress(current => current ? current : value); };
    offer(); window.addEventListener("anyvia:pairing-address", offer);
    return () => window.removeEventListener("anyvia:pairing-address", offer);
  }, []);
  const valid = pairingQrAddress(address);
  return <section aria-labelledby="pairing-qr-title">
    <h2 id="pairing-qr-title">{t("owner.devices.qr.title")}</h2>
    <p>{t("owner.devices.qr.instructions")}</p>
    <label htmlFor="pairing-qr-endpoint">{t("owner.devices.qr.endpoint")}</label>
    <input id="pairing-qr-endpoint" type="url" value={address} autoComplete="off" spellCheck={false}
      placeholder="https://…" onChange={event => setAddress(event.target.value)} />
    {valid ? <div><QRCodeSVG value={valid} size={240} marginSize={4} level="M" role="img" aria-label={t("owner.devices.qr.image")} />
      <p>{t("owner.devices.qr.confirm")}</p></div> : <p role="status">{t("owner.devices.qr.required")}</p>}
  </section>;
}
