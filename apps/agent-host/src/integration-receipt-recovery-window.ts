import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {dirname,join,basename,isAbsolute} from 'node:path';
import {performance} from 'node:perf_hooks';
import {closedObject,HostError} from '@anyvia/contracts/host';
import {readHostFile} from './private-file.js';

export interface ReceiptRecoveryTarget {effectId:string;connectionId:string;operationId:string;taskId:string;runId:string;commandDigest:string;payloadDigest:string}
/** A process-local read/settlement fence, never an execution authorization.
 * It deliberately cannot install the bounded test driver or grant a Source. */
export class IntegrationReceiptRecoveryWindow {
  readonly target:ReceiptRecoveryTarget;readonly configurationFile:string;
  private readonly input:Buffer;private readonly windowBytes:Buffer;private readonly inputPath:string;private readonly windowPath:string;private readonly end:number;
  private readonly configurationSha:string;private readonly started:number;private readonly monotonicStart:number;private wall:number;private mono:number;private closed=false;
  constructor(inputPath:string,private readonly now=Date.now,private readonly monotonic=()=>performance.now()){
    this.inputPath=inputPath;this.input=readHostFile(inputPath);const input=closedObject(JSON.parse(this.input.toString('utf8')),['format','windowFile','windowSha256','configurationFile']);
    if(input.format!=='anyvia.host.integration-receipt-recovery/1'||typeof input.windowFile!=='string'||typeof input.windowSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.windowSha256)||typeof input.configurationFile!=='string'||!isAbsolute(input.configurationFile))throw new HostError('INVALID_REQUEST');
    this.windowPath=input.windowFile;this.configurationFile=input.configurationFile;this.windowBytes=readHostFile(this.windowPath);const spec=JSON.parse(this.windowBytes.toString('utf8'));
    if(this.sha(this.windowBytes)!==input.windowSha256||spec.format!=='anyvia.owner-test-window/1'||spec.mode!=='accepted_task_reconciliation_only'||spec.ownerStartAuthorized!==true||!Number.isSafeInteger(spec.startAtMs)||!Number.isSafeInteger(spec.hardStopAtMs)||spec.startAtMs<0||spec.hardStopAtMs<=spec.startAtMs||spec.hardStopAtMs-spec.startAtMs>2700000||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(String(spec.windowId))||basename(this.windowPath)!=='owner-window-'+spec.windowId+'.private.json'||spec.maximumNewTasks!==0||spec.modelAttemptsAllowed!==0||spec.noFreshExecutionAuthorization!==true||spec.boundedTestAuthorization?.enabled===true)throw new HostError('AUTH_REVOKED');
    const target=closedObject(spec.recovery,['effectId','connectionId','operationId','taskId','runId','commandDigest','payloadDigest']),host=closedObject(spec.hostRecovery,['configurationFile','configurationSha256']);
    for(const key of ['effectId','connectionId','operationId','taskId','runId']as const)if(typeof target[key]!=='string'||!target[key]||target[key].length>256)throw new HostError('INVALID_REQUEST');
    for(const key of ['commandDigest','payloadDigest']as const)if(typeof target[key]!=='string'||!/^sha256:[a-f0-9]{64}$/.test(target[key]))throw new HostError('INVALID_REQUEST');
    if(host.configurationFile!==this.configurationFile||typeof host.configurationSha256!=='string'||!/^[a-f0-9]{64}$/.test(host.configurationSha256))throw new HostError('TARGET_CHANGED');
    this.target=Object.freeze(structuredClone(target)) as unknown as ReceiptRecoveryTarget;this.configurationSha=host.configurationSha256;this.end=spec.hardStopAtMs;
    this.started=this.wall=now();this.monotonicStart=this.mono=monotonic();if(this.started<spec.startAtMs)throw new HostError('AUTH_REVOKED');this.assertCurrent();
  }
  private sha(bytes:Buffer){return createHash('sha256').update(bytes).digest('hex');}
  assertCurrent=():void=>{
    if(this.closed)throw new HostError('AUTH_REVOKED');
    try{
      const wall=this.now(),mono=this.monotonic();if(!Number.isFinite(wall)||!Number.isFinite(mono)||wall<this.wall||mono<this.mono||wall>=this.end-5000||mono-this.monotonicStart>=Math.min(30000,this.end-this.started-5000))throw new HostError('AUTH_REVOKED');
      if(!readHostFile(this.inputPath).equals(this.input)||!readHostFile(this.windowPath).equals(this.windowBytes)||this.sha(readHostFile(this.configurationFile))!==this.configurationSha)throw new HostError('FENCE_STALE');
      const spec=JSON.parse(this.windowBytes.toString('utf8')),exchange=join(dirname(this.windowPath),'exchange',spec.windowId);
      if(existsSync(this.windowPath+'.bounded-test-stop-latch.json')||['owner-stop.request.json','native-stop-result.json','host-stop-result.json'].some(name=>existsSync(join(exchange,name))))throw new HostError('AUTH_REVOKED');
      this.wall=wall;this.mono=mono;
    }catch(error){this.closed=true;throw error;}
  };
  close():void{this.closed=true;}
}
