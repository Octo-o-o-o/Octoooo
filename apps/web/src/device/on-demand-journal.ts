import type { DeviceIdentity } from "@anyvia/client";
import type { OnDemandJournal, OnDemandRecord } from "@anyvia/client/on-demand";
import { t } from "../shared/i18n.js";

const databaseName = "anyvia.onDemandJournal.v1";
const storeName = "requests";
const fields = ["version", "binding", "requestId", "target", "phase", "createdAt", "storageVersion", "receiptRevision", "resolvedSessionId"];
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
/** Reject corrupt/expanded records without deleting them. No prompt, token or result belongs in this store. */
function checked(value: unknown, binding: string): OnDemandRecord {
  if (!object(value) || Object.keys(value).some(key => !fields.includes(key)) || value.version !== 1 || value.binding !== binding
    || typeof value.requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(value.requestId) || (value.phase !== "uncertain" && value.phase !== "accepted")
    || !Number.isSafeInteger(value.createdAt) || Number(value.createdAt) < 0 || !Number.isSafeInteger(value.storageVersion) || Number(value.storageVersion) < 1
    || (value.receiptRevision !== null && (!Number.isSafeInteger(value.receiptRevision) || Number(value.receiptRevision) < 1))
    || (value.resolvedSessionId !== null && (typeof value.resolvedSessionId !== "string" || !value.resolvedSessionId || value.resolvedSessionId.length > 1024)) || !object(value.target)) throw new Error(t("device.onDemand.journalInvalid"));
  const target = value.target;
  const nonempty = (name: string) => typeof target[name] === "string" && (target[name] as string).length > 0 && (target[name] as string).length <= 1024;
  if (!(Object.keys(target).length === 1 && nonempty("session_id") || Object.keys(target).length === 2 && nonempty("project_id") && nonempty("workspace_revision"))) throw new Error(t("device.onDemand.journalInvalid"));
  return structuredClone(value) as unknown as OnDemandRecord;
}
function canonical(value: OnDemandRecord): string {
  const target = value.target.session_id !== undefined ? ["session", value.target.session_id] : ["project", value.target.project_id, value.target.workspace_revision];
  return JSON.stringify([value.version, value.binding, value.requestId, target, value.phase, value.createdAt, value.storageVersion, value.receiptRevision, value.resolvedSessionId]);
}

export async function onDemandBinding(base: string, identity: DeviceIdentity): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([new URL(base).origin, identity.id, identity.token]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName); };
    request.onerror = () => { settled = true; reject(new Error(t("device.onDemand.journalUnavailable"))); };
    request.onblocked = () => { settled = true; reject(new Error(t("device.onDemand.journalUnavailable"))); };
    request.onsuccess = () => {
      if (settled) { request.result.close(); return; }
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

/** The read/compare/write all happen inside one readwrite transaction, including across tabs. */
export class IndexedDbOnDemandJournal implements OnDemandJournal {
  constructor(private readonly binding: string) {
    if (!/^[a-f0-9]{64}$/.test(binding)) throw new Error(t("device.onDemand.journalInvalid"));
  }
  async read(): Promise<OnDemandRecord | null> {
    const database = await openDatabase();
    try {
      return await new Promise<OnDemandRecord | null>((resolve, reject) => {
        const transaction = database.transaction(storeName, "readonly");
        const request = transaction.objectStore(storeName).get(this.binding);
        let value: OnDemandRecord | null = null, failure: Error | null = null;
        request.onsuccess = () => {
          try { value = request.result === undefined ? null : checked(request.result, this.binding); }
          catch (error) { failure = error instanceof Error ? error : new Error(t("device.onDemand.journalInvalid")); transaction.abort(); }
        };
        transaction.oncomplete = () => resolve(value);
        transaction.onabort = () => reject(failure ?? new Error(t("device.onDemand.journalUnavailable")));
        transaction.onerror = () => { failure ??= new Error(t("device.onDemand.journalUnavailable")); };
      });
    } finally { database.close(); }
  }
  async replace(expected: OnDemandRecord | null, value: OnDemandRecord): Promise<void> {
    const prior = expected === null ? null : checked(expected, this.binding);
    const next = checked(value, this.binding);
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName), request = store.get(this.binding);
        let failure: Error | null = null;
        request.onsuccess = () => {
          try {
            const previous = request.result === undefined ? null : checked(request.result, this.binding);
            if ((previous === null ? null : canonical(previous)) !== (prior === null ? null : canonical(prior))
              || next.storageVersion !== (previous?.storageVersion ?? 0) + 1
              || (previous?.phase === "uncertain" && previous.requestId !== next.requestId)
              || (previous?.requestId === next.requestId && (JSON.stringify(previous.target) !== JSON.stringify(next.target) || previous.createdAt !== next.createdAt
                || (previous.resolvedSessionId !== null && previous.resolvedSessionId !== next.resolvedSessionId)
                || (previous.receiptRevision !== null && (next.receiptRevision === null || next.receiptRevision < previous.receiptRevision
                  || previous.phase === "uncertain" && next.phase === "accepted" && next.receiptRevision === previous.receiptRevision))))) throw new Error(t("device.onDemand.journalConflict"));
            store.put(next, this.binding);
          } catch (error) { failure = error instanceof Error ? error : new Error(t("device.onDemand.journalUnavailable")); transaction.abort(); }
        };
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(failure ?? new Error(t("device.onDemand.journalUnavailable")));
        transaction.onerror = () => { failure ??= new Error(t("device.onDemand.journalUnavailable")); };
      });
    } finally { database.close(); }
  }
}
