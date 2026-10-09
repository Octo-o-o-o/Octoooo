import type Database from "better-sqlite3";
import type {NativeHumanChannel} from "@anyvia/connector-api";
import type {PersonalVault} from "../adapters/sqlite/personal-vault.js";
import type {PersonalDispatch} from "../adapters/sqlite/personal-dispatch.js";
import {PersonalHumanRequests} from "../adapters/sqlite/personal-human-requests.js";
import {PersonalHumanDecisions} from "../adapters/sqlite/personal-human-decisions.js";
import {PersonalDecisionSessions} from "../adapters/sqlite/personal-decision-sessions.js";
import {PersonalHumanBroker} from "../adapters/sqlite/personal-human-broker.js";
import {HumanResponseWorker} from "../adapters/sqlite/human-response-worker.js";
export class PersonalHumanRuntime {
 readonly requests:PersonalHumanRequests;readonly decisions:PersonalHumanDecisions;readonly sessions:PersonalDecisionSessions;readonly broker:PersonalHumanBroker;private worker:HumanResponseWorker|undefined;
 constructor(private db:Database.Database,vault:PersonalVault,cases:{onDeleted(listener:(spaceId:string,id:string)=>void):()=>void},runtime:{nativeHumanChannel(projectId:string,threadId:string):NativeHumanChannel;closeNativeHumanRuntime(projectId:string):void},ownerCredentialDigest:()=>string){
  this.requests=new PersonalHumanRequests(db,vault);this.sessions=new PersonalDecisionSessions(db,vault,ownerCredentialDigest);this.broker=new PersonalHumanBroker(db,vault,this.requests,runtime,cases);this.decisions=new PersonalHumanDecisions(db,vault,this.requests,this.sessions,this.broker);
 }
 start(dispatch:PersonalDispatch){if(this.worker)return;this.worker=new HumanResponseWorker(this.db,dispatch,this.requests,this.broker);this.worker.start();}
 async dispose(){this.broker.dispose();await this.worker?.dispose();this.worker=undefined;}
}
