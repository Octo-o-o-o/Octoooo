import {test,expect,vi} from 'vitest';
import {mkdtempSync,realpathSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {PersonalConnection} from '@anyvia/contracts/types';
import {claudeTestBinary} from './helpers/native-provider-binaries.js';
import {MacControlledProcess} from '../apps/gateway/src/adapters/macos-controlled-process.js';
import {MacClaudeScope} from '../apps/gateway/src/adapters/claude-macos-scope.js';
test.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('UPGRADE.T11.990 Mac official Claude SDK owned process initializes with OS deny-all network and no account',async()=>{
 let stderr='';const spawn=MacControlledProcess.prototype.spawn;const spy=vi.spyOn(MacControlledProcess.prototype,'spawn').mockImplementation(function(this:MacControlledProcess,args,env){const child=spawn.call(this,args,env);child.stderr.on('data',chunk=>{stderr+=String(chunk).slice(0,8000);});return child;});
 const root=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-claude-mac-'))),id=randomUUID();
 const c={id,revision:1,connectionEpoch:1,hostId:'test-mac',profileId:'mac-offline',provider:'claude-agent-sdk'} as PersonalConnection;
 try{const scope=await MacClaudeScope.acquire({root,executable:claudeTestBinary(),hostId:'test-mac',profileId:'mac-offline'},c,new AbortController().signal);try{expect(scope.transport.active).toBe(true);expect(scope.binding.policy.networkDisabled).toBe(true);expect(scope.transport.snapshot()).toEqual([]);}finally{await scope.close();}expect(readdirSync(root)).toEqual([]);}catch(error){throw new Error('Controlled native startup failed: '+stderr,{cause:error});}finally{spy.mockRestore();rmSync(root,{recursive:true,force:true});}
},45000);
