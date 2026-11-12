import { t } from "../shared/i18n.js";
import { gatewayMeta } from "../shared/desktop.js";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Device } from "./device.js";
import { OnDemandDevice } from "./on-demand.js";
import { OriginBoundary } from "../shared/origin.js";
import { Shell, GatewayForm } from "../shared/shell.js";
function App() {
  const [base, setBase] = useState(sessionStorage.getItem("anyvia.gateway.v1") ?? gatewayMeta());
  function connect(value: string) { sessionStorage.setItem("anyvia.gateway.v1", value); setBase(value); }
  const onDemand = new URLSearchParams(location.search).get("experience") === "on-demand";
  return base ? onDemand ? <OnDemandDevice key={base} base={base} disconnect={() => connect("")} /> : <Device key={base} base={base} disconnect={() => connect("")} /> : <Shell title={t("device.main.message001")} status={t("device.main.message002")}><GatewayForm onConnect={connect} /></Shell>;
}
createRoot(document.getElementById("root")!).render(<OriginBoundary product="device"><App /></OriginBoundary>);
