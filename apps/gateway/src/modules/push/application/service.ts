import { createHash, randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { Activity } from "@anyvia/contracts/types";
import type { PushProvider, PushRegistration, PushSender } from "../domain/types.js";
import type { PushRepository, PushAuthorization } from "../ports/repository.js";
const providerNames: PushProvider[] = ["apns", "fcm", "harmony"];
export class NativePush {
  private stopped = false;
  private readonly jobs = new Set<Promise<void>>();
  private readonly controllers = new Set<AbortController>();
  constructor(private readonly store: PushRepository, private readonly authorization: PushAuthorization,
    private readonly enabled: PushProvider[], private readonly sender: PushSender,
    private readonly mayNotify: (deviceId: string, activity: Activity) => boolean) {}
  status(deviceId: string): { configured: PushProvider[]; registered: boolean; provider: PushProvider | null; last: string | null } {
    const row = this.registration(deviceId);
    const last = this.store.lastAttempt(deviceId);
    return { configured: this.enabled, registered: row !== undefined, provider: row?.provider ?? null, last: last?.state ?? null };
  }
  register(deviceId: string, input: unknown): void {
    const row = input as Record<string, unknown> | null;
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 2 || !Object.hasOwn(row, "provider") || !Object.hasOwn(row, "token") || !providerNames.includes(row.provider as PushProvider) || typeof row.token !== "string" || !/^[A-Za-z0-9_:~.+=/-]{16,4096}$/.test(row.token) || (row.provider === "apns" && !/^[a-fA-F0-9]{32,512}$/.test(row.token))) throw new ApplicationError("推送注册无效");
    const device = this.store.getDevice(deviceId);
    if (!device || !this.authorization.active(deviceId) || !["mobile", "tablet"].includes(device.form_factor) || this.authorization.description(deviceId).parent_id !== null) throw new ApplicationError("此设备只使用伴机通知镜像", "forbidden");
    if (!this.enabled.includes(row.provider as PushProvider)) throw new ApplicationError("该推送提供商未配置", "unavailable");
    const fingerprint = this.authorization.fingerprint(deviceId);
    this.store.register({ device_id: deviceId, fingerprint, provider: row.provider as PushProvider, token: row.token as string, revision: randomUUID() });
  }
  remove(deviceId: string): void { this.store.remove(deviceId); }

  private registration(deviceId: string): PushRegistration | undefined {
    const row = this.store.registration(deviceId);
    return row && this.enabled.includes(row.provider) && this.authorization.active(deviceId) && row.fingerprint === this.authorization.fingerprint(deviceId) ? row : undefined;
  }
  publish(activity: Activity, eventId: string): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const rows = this.store.devices();
    const job = Promise.all(rows.map(async ({ device_id }) => {
      const row = this.registration(device_id);
      const allowed = () => { const current = this.store.getActivity(activity.id); return !this.stopped && this.registration(device_id)?.revision === row?.revision && current !== null && current.status === "unread" && this.mayNotify(device_id, current); };
      if (!row || !allowed()) return;
      const id = createHash("sha256").update(JSON.stringify([eventId, device_id, row.fingerprint])).digest("hex");
      const created = this.store.beginAttempt(id, device_id, row.provider, new Date().toISOString());
      if (!created) return;
      const controller = new AbortController(); this.controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 15000);
      let state: string;
      try { state = await this.sender(row, { notification_id: id, type: "octoooo.refresh", title: "Anyvia", body: "有更新，打开应用查看" }, allowed, controller.signal); }
      catch { state = controller.signal.aborted ? "unknown" : "failed"; }
      finally { clearTimeout(timer); this.controllers.delete(controller); }
      this.store.finishAttempt(id, state, new Date().toISOString());
    })).then(() => {});
    this.jobs.add(job); void job.finally(() => this.jobs.delete(job)).catch(() => {}); return job;
  }
  /** Internal personal permission adapter only; generic notice carries no source identity or business body. */
  publishPersonal(deviceId:string,eventKey:string,assertCurrent:()=>void,outerSignal:AbortSignal):Promise<void>{
    if(this.stopped||outerSignal.aborted)return Promise.resolve();
    const row=this.registration(deviceId);if(!row)return Promise.resolve();
    const allowed=()=>{try{if(this.stopped||outerSignal.aborted||this.registration(deviceId)?.revision!==row.revision)return false;assertCurrent();return true;}catch{return false;}};
    if(!allowed())return Promise.resolve();
    const id=createHash("sha256").update(JSON.stringify(['personal-update/1',eventKey,deviceId,row.fingerprint,row.revision])).digest('hex');
    if(!this.store.beginAttempt(id,deviceId,row.provider,new Date().toISOString()))return Promise.resolve();
    const controller=new AbortController(),abort=()=>controller.abort();this.controllers.add(controller);outerSignal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,15000);
    const job=(async()=>{let state:string;try{state=await this.sender(row,{notification_id:id,type:'octoooo.refresh',title:'Anyvia',body:'有更新，打开应用查看'},allowed,controller.signal);}catch{state=controller.signal.aborted?'unknown':'failed';}finally{clearTimeout(timer);outerSignal.removeEventListener('abort',abort);this.controllers.delete(controller);}this.store.finishAttempt(id,state,new Date().toISOString());})();
    this.jobs.add(job);void job.finally(()=>this.jobs.delete(job)).catch(()=>{});return job;
  }
  async stop(): Promise<void> { this.stopped = true; for (const controller of this.controllers) controller.abort(); await Promise.allSettled([...this.jobs]); }
}
