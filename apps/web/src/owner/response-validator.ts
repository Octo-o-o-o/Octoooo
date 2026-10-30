import { loadOwnerHttpValidator } from "@anyvia/contracts/browser/owner-lazy";
import type { OwnerHttpContract } from "@anyvia/contracts/browser/owner";

/** Cancel this wait, never the shared module import or another request's validator. */
export function ownerResponseValidator(kind: OwnerHttpContract, signal: AbortSignal): Promise<(value: unknown) => boolean> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener("abort", abort); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    loadOwnerHttpValidator(kind).then(validate => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason); else resolve(validate);
    }, cause => {
      signal.removeEventListener("abort", abort);
      reject(signal.aborted ? signal.reason : new Error("校验组件未能加载，本次请求尚未发送。请刷新页面后重试。", { cause }));
    });
  });
}
