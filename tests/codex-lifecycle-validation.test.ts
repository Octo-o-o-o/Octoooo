import {CodexLogin} from "../apps/gateway/src/adapters/codex-login.js";
import {it,expect} from "vitest";
import {validateCodexLifecycleResponse} from "../apps/gateway/src/adapters/codex-lifecycle-validation.js";
it('UPGRADE.T06.106 official account schema rejects malformed authentication evidence',()=>{
 expect(()=>validateCodexLifecycleResponse('account/read',{account:null,requiresOpenaiAuth:true,workspaceRouting:null})).not.toThrow();
 for(const invalid of [{},{account:null,requiresOpenaiAuth:'true'},{account:{type:'invented-account'},requiresOpenaiAuth:false}])expect(()=>validateCodexLifecycleResponse('account/read',invalid)).toThrow();
});
it('UPGRADE.T06.107 official initialize schema rejects incomplete capability evidence',()=>{
 expect(()=>validateCodexLifecycleResponse('initialize',{})).toThrow();
});

it('UPGRADE.T06.111 synthetic protocol fixture requires matching original login ID and rejects late success',()=>{let now=100;const login=new CodexLogin(()=>now);login.start();login.receive({loginId:'wrong',success:true});login.accept({type:'chatgptDeviceCode',loginId:'actual',verificationUrl:'https://auth.openai.com/codex/device',userCode:'PUBLIC-CODE'});expect(login.inspect('actual').state).toBe('pending');login.cancel();login.receive({loginId:'actual',success:true});expect(login.inspect('actual').state).toBe('cancelled');login.start();login.accept({type:'chatgptDeviceCode',loginId:'new',verificationUrl:'https://auth.openai.com/codex/device',userCode:'PUBLIC-CODE'});now+=600001;login.receive({loginId:'new',success:true});expect(login.inspect('new').state).toBe('cancelled');});
it('UPGRADE.T06.112 synthetic protocol fixture rejects credential-token modes and untrusted browser origins',()=>{for(const response of [{type:'apiKey'},{type:'chatgptAuthTokens'},{type:'chatgptDeviceCode',loginId:'public',userCode:'PUBLIC-CODE',verificationUrl:'https://evil.invalid/codex/device'}]){const login=new CodexLogin();login.start();expect(()=>login.accept(response)).toThrow();}});
