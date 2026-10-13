import { assetUrl, validDeviceHttpContract, type DeviceHttpContract } from "@anyvia/contracts/browser";
import { Replica } from "./cache.js";

interface Step { op: string; payload?: unknown; epoch?: number; requestedCursor?: string; now: number }
interface Scenario { id: string; mode: string; steps: unknown[] }
const select = document.querySelector<HTMLSelectElement>("#scenario")!;
const next = document.querySelector<HTMLButtonElement>("#next")!;
const output = document.querySelector<HTMLElement>("#state")!;
const list = document.querySelector<HTMLElement>("#items")!;
let cache = new Replica(); let index = 0;
function render(accepted: boolean, operation: string): void {
  output.textContent = JSON.stringify({ accepted, operation, count: cache.items.length, cursor: cache.cursor !== null, epoch: cache.epoch,
    firstStatus: cache.items[0]?.value.status ?? null });
  list.replaceChildren(...cache.items.map((item) => {
    const row = document.createElement("li"); row.textContent = `${item.kind} · ${String(item.value.title ?? item.id)} · ${String(item.value.status ?? "")}`;
    return row;
  }));
}
try {
  const schema = await (await fetch(assetUrl("docs/contracts/1.2.0/snapshot-page.schema.json"))).json() as { $id: string };
  if (schema.$id !== "urn:octoooo:schema:snapshot-page:1.2.0") throw new Error("Missing packaged schema");
  const vectors = await (await fetch(assetUrl("fixtures/architecture/http-responses.json"))).json() as Array<{ contract: DeviceHttpContract; value: unknown; valid: boolean }>;
  for (const vector of vectors) if (validDeviceHttpContract(vector.contract, vector.value) !== vector.valid) throw new Error(`HTTP contract fixture failed: ${vector.contract}`);
  output.dataset.httpFixtures = String(vectors.length);
  const catalogue = await (await fetch(assetUrl("fixtures/architecture/scenarios.json"))).json() as Scenario[];
  for (const scenario of catalogue) { const option = document.createElement("option"); option.value = scenario.id; option.textContent = scenario.id; select.append(option); }
  select.onchange = () => { cache = new Replica(); index = 0; output.dataset.step = "0"; next.disabled = false; render(false, "reset"); };
  next.onclick = async () => {
    next.disabled = true;
    const requestCache = cache; const requestEpoch = cache.epoch;
    const requestScenario = select.value; const requestIndex = index;
    try {
      const response = await fetch(`/fixture/${encodeURIComponent(requestScenario)}/${requestIndex}`, { signal: AbortSignal.timeout(5_000) });
      if (cache !== requestCache) return;
      if (!response.ok) throw new Error(`Fixture HTTP ${response.status}`);
      const step = await response.json() as Step;
      if (cache !== requestCache) return;
      const epoch = step.epoch ?? requestEpoch;
      let accepted = false;
      if (step.op === "snapshot") accepted = cache.snapshot(step.payload, epoch, step.now);
      else if (step.op === "delta") accepted = cache.delta(step.payload, epoch, step.requestedCursor ?? cache.cursor);
      else cache.invalidate();
      render(accepted, step.op); index++; output.dataset.step = String(index);
      next.disabled = index >= catalogue.find((scenario) => scenario.id === select.value)!.steps.length;
    } catch (error) {
      if (cache !== requestCache) return;
      cache.invalidate(); render(false, String(error));
    }
  };
  render(false, "ready"); next.disabled = false;
} catch (error) { output.textContent = String(error); }
