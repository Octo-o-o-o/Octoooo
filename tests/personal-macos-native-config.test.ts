import {test,expect} from 'vitest';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseMacClaudeProfile,parseMacOpenCodeProfile,MacClaudeConnections,MacOpenCodeConnections} from '../apps/gateway/src/gateway/personal-macos-native.js';
test.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('UPGRADE.T11.994 Mac production profile parser rejects unknown fields and preserves explicit model credential path without reading accounts',()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-native-config-'))),path=join(root,'profile.json');const config={root,executable:join(root,'agent'),hostId:'local-mac',profileId:'mac-explicit-model',model:{credentialFile:join(root,'not-read-until-owned-acquire'),recipientId:'my-explicit-recipient',maxOutputTokens:4096,maxCostMicros:1000000}};
 try{writeFileSync(path,JSON.stringify(config),{mode:0o600});expect(parseMacClaudeProfile(path)).toEqual(config);expect(parseMacOpenCodeProfile(path)).toEqual(config);expect(new MacClaudeConnections(config).profiles()[0]).toMatchObject({id:config.profileId,provider:'claude-agent-sdk'});expect(new MacOpenCodeConnections(config).profiles()[0]).toMatchObject({id:config.profileId,provider:'opencode-server'});writeFileSync(path,JSON.stringify({...config,token:'denied'}));expect(()=>parseMacClaudeProfile(path)).toThrow();writeFileSync(path,JSON.stringify({...config,model:{...config.model,maxCostMicros:1}}));expect(()=>parseMacOpenCodeProfile(path)).toThrow();expect(parseMacClaudeProfile(undefined)).toBeUndefined();}finally{rmSync(root,{recursive:true,force:true});}
});
