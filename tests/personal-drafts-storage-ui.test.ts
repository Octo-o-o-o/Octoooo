import type { EncryptedDrafts as DraftStore } from "../apps/web/src/shared/encrypted-drafts.js";
/** Isolated storage integration (three-engine 171046 matrix passed): real browser WebCrypto/IndexedDB; no fake provider.
 * Place at tests/ only after review; esbuild transpilation serves this isolated module, not the Owner app.
 * This suite proves neither production mounting nor offline cold start/crash recovery.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { transform } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { expect, it } from "vitest";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";

it("UPGRADE.T02.608 real encrypted draft persistence, isolation, conflict branches and lock", async () => {
  const module = await transform(readFileSync(resolve("apps/web/src/shared/encrypted-drafts.ts"), "utf8"), { loader: "ts", format: "esm", target: "es2022" });
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", request.url === "/store.js" ? "text/javascript" : "text/html");
    response.end(request.url === "/store.js" ? module.code : '<!doctype html><title>Real local crypto draft fixture</title><script type="module">import {EncryptedDrafts} from "/store.js"; window.draftModule={EncryptedDrafts};</script>');
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    browser = await ({ chromium, firefox, webkit })[resolveBrowserEngine()].launch();
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    await page.waitForFunction(() => !!(window as unknown as { draftModule?: unknown }).draftModule);
    const result = await page.evaluate(async () => {
      const { EncryptedDrafts } = (window as unknown as { draftModule: { EncryptedDrafts: typeof DraftStore } }).draftModule;
      const scope = { nodeId: "synthetic-node-A", ownerId: "synthetic-owner-A" }, secret = "PUBLIC-SYNTHETIC-PLAINTEXT-MARKER";
      const mutableScope = { ...scope }, connecting = EncryptedDrafts.connect(mutableScope);
      mutableScope.nodeId = "changed-after-connect";
      const snapshotted = await connecting;
      if (snapshotted.scope.nodeId !== scope.nodeId) throw new Error("connect identity changed during digest");
      snapshotted.dispose();
      const a = await EncryptedDrafts.connect(scope), b = await EncryptedDrafts.connect(scope);
      const phrase = "independent-synthetic-local-draft-password";
      await a.initialize(phrase, { explicitOfflineStorage: true }); await b.unlock(phrase);
      const input = { id: "draft-A", expectedRevision: 0, spaceId: "space-A", kind: "personal-record", target: { kind: "record", recordId: "PRIVATE-TARGET-REFERENCE", recordRevision: 4 }, payload: { text: secret } } as const;
      const first = await a.save(input), conflict = await b.save({ ...input, payload: { text: secret + "-CONFLICT" } });
      const original = await a.read("draft-A", "space-A", "personal-record"), branch = await a.read(conflict.draft.id, "space-A", "personal-record");
      let wrongSpaceRejected = false; try { await a.read("draft-A", "space-B", "personal-record"); } catch { wrongSpaceRejected = true; }
      const other = await EncryptedDrafts.connect({ ...scope, ownerId: "synthetic-owner-B" }); const otherStatus = await other.status(); other.dispose();
      const device = await EncryptedDrafts.connect({ nodeId: scope.nodeId, deviceBindingId: "a".repeat(64) });
      await device.initialize(phrase, { explicitOfflineStorage: true });
      await device.save({id:"original-input",expectedRevision:0,spaceId:"space-A",kind:"input",target:{kind:"none"},payload:{text:secret,requestId:"original-request",state:"unknown"}});
      const rebound = await EncryptedDrafts.connect({ nodeId: scope.nodeId, deviceBindingId: "b".repeat(64) });
      if ((await rebound.status()).configured || device.profileId === a.profileId) throw new Error("device/owner or re-pair identity collision");
      const ownerCatalog = await EncryptedDrafts.catalog(), deviceCatalog = await EncryptedDrafts.catalog("device");
      if (ownerCatalog.some(p=>p.scope.deviceBindingId!==undefined) || deviceCatalog.length!==1 || deviceCatalog[0]!.scope.ownerId!==undefined) throw new Error("offline owner picker mixed device permissions");
      let mixed=false;try{await EncryptedDrafts.connect({nodeId:scope.nodeId,ownerId:scope.ownerId,deviceBindingId:"a".repeat(64)} as never);}catch{mixed=true;}
      if(!mixed)throw new Error("mixed principal accepted");
      await device.lock(); device.dispose(); rebound.dispose();
      const serialized = await new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("anyvia-explicit-private-drafts-v1"); open.onerror = () => reject(open.error);
        open.onsuccess = () => { const db = open.result, tx = db.transaction(["profiles", "drafts"]), values: unknown[] = [];
          for (const name of ["profiles", "drafts"]) { const query = tx.objectStore(name).getAll(); query.onsuccess = () => values.push(query.result); }
          tx.oncomplete = () => { db.close(); resolve(JSON.stringify(values, (_key, value) => value instanceof ArrayBuffer ? Array.from(new Uint8Array(value)) : value)); }; tx.onabort = () => { db.close(); reject(tx.error); };
        };
      });
      // Real persisted tampering and aborted IDB writes: no substituted WebCrypto/provider.
      const db = await new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open("anyvia-explicit-private-drafts-v1");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      const stored = await new Promise<Record<string,unknown>>((resolve,reject)=>{const tx=db.transaction("drafts"),q=tx.objectStore("drafts").get([a.profileId,"draft-A"]);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      const persist = (row:Record<string,unknown>,abort=false)=>new Promise<void>((resolve,reject)=>{const tx=db.transaction("drafts","readwrite",{durability:"strict"});tx.objectStore("drafts").put(row);tx.oncomplete=()=>resolve();tx.onabort=()=>abort?resolve():reject(tx.error);if(abort)tx.abort();});
      let tamperRejections=0;
      try {
        for(const part of ["key","header","body"]){const changed=structuredClone(stored);const box=changed[part] as {ciphertext:ArrayBuffer};const bytes=new Uint8Array(box.ciphertext);bytes[0]=bytes[0]!^1;await persist(changed);try{await a.read("draft-A","space-A","personal-record");throw new Error("tampered cipher accepted");}catch(error){if(error instanceof Error&&error.message==="tampered cipher accepted")throw error;tamperRejections++;}finally{await persist(stored);}}
        await persist({...stored,spaceId:"space-forged"});try{await a.read("draft-A","space-forged","personal-record");throw new Error("AAD substitution accepted");}catch(error){if(error instanceof Error&&error.message==="AAD substitution accepted")throw error;tamperRejections++;}finally{await persist(stored);}
        await persist({...stored,deleted:true,bytes:0},true);const intact=await a.read("draft-A","space-A","personal-record");if((intact.payload as {text:string}).text!==secret)throw new Error("aborted write changed committed draft");
      }finally{await persist(stored);db.close();}
      if(tamperRejections!==4)throw new Error("missing AEAD rejection");
      let notifiedAfterThrow = false;
      a.onLocked(() => { throw new Error("synthetic view failure"); });
      a.onLocked(() => { notifiedAfterThrow = true; });
      await a.lock(); if (!notifiedAfterThrow) throw new Error("view callback prevented lock lifecycle");
      let lockedRejected = false; try { await b.read("draft-A", "space-A", "personal-record"); } catch { lockedRejected = true; }
      a.dispose(); b.dispose();
      return { first: first.state, conflict: conflict.state, original: (original.payload as {text:string}).text, branch: (branch.payload as {text:string}).text, wrongSpaceRejected, otherConfigured: otherStatus.configured, lockedRejected, leaksText: serialized.includes(secret), leaksTarget: serialized.includes("PRIVATE-TARGET-REFERENCE"), leaksPassword: serialized.includes(phrase) };
    });
    expect(result).toEqual({ first: "saved", conflict: "conflict", original: "PUBLIC-SYNTHETIC-PLAINTEXT-MARKER", branch: "PUBLIC-SYNTHETIC-PLAINTEXT-MARKER-CONFLICT", wrongSpaceRejected: true, otherConfigured: false, lockedRejected: true, leaksText: false, leaksTarget: false, leaksPassword: false });
    await page.reload();
    // Offline AFTER shell load is deliberately distinguished from offline cold start.
    await page.waitForFunction(() => !!(window as unknown as { draftModule?: unknown }).draftModule);
    await context.setOffline(true);
    const recovery = await page.evaluate(async () => {
      const { EncryptedDrafts } = (window as unknown as { draftModule: { EncryptedDrafts: typeof DraftStore } }).draftModule;
      const store = await EncryptedDrafts.connect({ nodeId: "synthetic-node-A", ownerId: "synthetic-owner-A" });
      const device = await EncryptedDrafts.connect({nodeId:"synthetic-node-A",deviceBindingId:"a".repeat(64)});
      if((await device.status()).unlocked)throw new Error("device key survived reload unlocked");
      await device.unlock("independent-synthetic-local-draft-password");
      const original=await device.read("original-input","space-A","input");
      if((original.payload as {requestId:string;state:string}).requestId!=="original-request" || (original.payload as {state:string}).state!=="unknown")throw new Error("original pending identity lost");
      device.dispose();
      const before = await store.status(); let wrongPasswordRejected = false;
      try { await store.unlock("incorrect-independent-password"); } catch { wrongPasswordRejected = true; }
      await store.unlock("independent-synthetic-local-draft-password"); const recovered = await store.read("draft-A", "space-A", "personal-record");
      await store.remove("draft-A", recovered.revision); let staleRejected = false;
      try { await store.save({ id: "draft-A", expectedRevision: recovered.revision, spaceId: "space-A", kind: "personal-record", target: { kind: "none" }, payload: { text: "must-not-resurrect" } }); } catch { staleRejected = true; }
      store.dispose(); return { before: before.unlocked, wrongPasswordRejected, text: (recovered.payload as {text:string}).text, staleRejected };
    });
    expect(recovery).toEqual({ before: false, wrongPasswordRejected: true, text: "PUBLIC-SYNTHETIC-PLAINTEXT-MARKER", staleRejected: true });
  } finally {
    await browser?.close(); await new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); });
  }
}, 60000);
