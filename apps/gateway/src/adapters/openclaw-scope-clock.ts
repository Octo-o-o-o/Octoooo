/** Runtime-local deadlines complement the authoritative durable Vault clock.
 * An authority snapshot may predate a later wall sample within one operation;
 * actual wall/monotonic regression is distinct and permanently retires this lease. */
export class OpenClawScopeClock {
 private lastWall:number;private lastMono:number;private effective:number;private readonly quoteDeadline:number;
 private leaseDeadline=Infinity;private started=false;private dead=false;
 constructor(private readonly quoteExpiresAt:number,private readonly wall:()=>number=Date.now,private readonly monotonic:()=>number=()=>performance.now()){
  const now=wall(),mono=monotonic();if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(quoteExpiresAt)||quoteExpiresAt<=now||!Number.isFinite(mono)||mono<0)throw Error('OpenClaw scope clock invalid');
  this.lastWall=now;this.lastMono=mono;this.effective=now;this.quoteDeadline=mono+(quoteExpiresAt-now);
 }
 observe(authorityTime?:number):number {
  if(this.dead)throw Error('OpenClaw scope clock retired');const now=this.wall(),mono=this.monotonic();
  if(!Number.isSafeInteger(now)||now<this.lastWall||!Number.isFinite(mono)||mono<this.lastMono||authorityTime!==undefined&&(!Number.isSafeInteger(authorityTime)||authorityTime<0)){this.dead=true;throw Error('OpenClaw scope clock regressed');}
  this.lastWall=now;this.lastMono=mono;this.effective=Math.max(this.effective,now,authorityTime??now);
  if(this.effective>=this.quoteExpiresAt||mono>=this.quoteDeadline||mono>=this.leaseDeadline){this.dead=true;throw Error('OpenClaw scope deadline expired');}
  return this.effective;
 }
 startLease(milliseconds:number):number {
  this.observe();if(this.started||!Number.isSafeInteger(milliseconds)||milliseconds<=0||milliseconds>90000)throw Error('OpenClaw scope lease cannot reset');this.started=true;this.leaseDeadline=Math.min(this.lastMono+milliseconds,this.quoteDeadline);
  return Math.min(this.lastWall+milliseconds,this.quoteExpiresAt);
 }
}
