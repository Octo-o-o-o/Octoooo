import {ClientError} from '../../modules/shared/client-error.js';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalFollowupCompiler,FollowupCompileInput} from './personal-followup-compiler.js';
import type {AcpExecutionBinding} from '../../modules/shared/acp-invocation-types.js';
import type {PersonalAcpInvocations} from './personal-acp-invocations.js';
export class PersonalFollowups {
 constructor(private compiler:PersonalFollowupCompiler,private acp:PersonalAcpInvocations,private runtime?:{prepare(spaceId:string,connectionId:string,revision:number,expected:PersonalWriteBoundary):Promise<AcpExecutionBinding>}){acp.attachFollowups(compiler);}
 async prepare(spaceId:string,connectionId:string,revision:number,expected:PersonalWriteBoundary){if(!this.runtime)throw new ClientError('受控追问运行时未配置',503);const b=await this.runtime.prepare(spaceId,connectionId,revision,expected);return {state:'prepared' as const,connectionId:b.connectionId,nativeSessionId:b.nativeSessionId,instanceEpoch:b.instanceEpoch,expiresAt:b.policy.expiresAt};}
 compile(input:FollowupCompileInput){const d=this.compiler.compile(input);return{id:d.ref,spaceId:d.spaceId,caseId:d.caseId,expiresAt:d.expiresAt,action:{id:'followup',kind:'ask_followup' as const,purpose:d.purpose,compiledActionRef:d.ref,maxCostMicros:1000000,workUnits:1},effectPresentation:d.effectPresentation,actor:'representative' as const,state:'compiled_not_authorized' as const};}
 submit(input:{spaceId:string;id:string;mandateId:string;mandateRevision:number;actionId:string;expected:PersonalWriteBoundary}){return this.acp.enqueueMandate({...input,compilerRef:input.id});}
 deliver(spaceId:string,id:string,expected:PersonalWriteBoundary){return this.acp.deliver(spaceId,id,expected);}
 get(spaceId:string,id:string,expected:PersonalWriteBoundary){if(!this.compiler.owns(id))throw new ClientError('追问编译不存在',404);const value=this.acp.get(spaceId,id,expected);if(value.state==='queued'&&!value.representative)throw new ClientError('此调用不是代表追问',409);return {id,spaceId,caseId:value.caseId,actor:'representative' as const,dispatch:value.dispatch,source:value.observation,output:value.output??null,executionOutcome:'not_inferred' as const,monetaryAmount:'unknown' as const};}
 observe(spaceId:string,id:string,expected:PersonalWriteBoundary){this.acp.observe(spaceId,id,expected);return this.get(spaceId,id,expected);}
}
