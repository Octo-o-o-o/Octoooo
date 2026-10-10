import {test,expect} from 'vitest';
import {join,resolve} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {parseOpenClawConnectionProfile} from '../apps/gateway/src/gateway/personal-openclaw-config.js';
import {OpenClawReadonlyClient} from '../apps/gateway/src/adapters/openclaw-readonly-client.js';
test('UPGRADE.T06.976 private OpenClaw profile refuses arbitrary plaintext endpoints, inline credentials and unsafe binding keys',()=>{
 const root=resolve('artifacts/w09-config-test-fixtures',randomUUID());ensurePrivateDirectory(root);
 const profile={url:'wss://example.invalid/',token:'public-synthetic-token',hostId:'public-host',bindingKey:randomBytes(32).toString('hex')};
 const load=(value:unknown)=>{const path=join(root,randomUUID()+'.json');writePrivateFileExclusive(path,JSON.stringify(value));return()=>parseOpenClawConnectionProfile(path);};
 expect(load(profile)()).toEqual(profile);expect(parseOpenClawConnectionProfile(undefined)).toBeUndefined();expect(()=>parseOpenClawConnectionProfile('relative.json')).toThrow();
 for(const url of ['ws://example.invalid/','http://127.0.0.1/','wss://token@example.invalid/','wss://example.invalid/?token=public','wss://example.invalid/#secret','wss://example.invalid/path']){expect(load({...profile,url})).toThrow();expect(()=>new OpenClawReadonlyClient({url,token:profile.token,expectedVersion:'2026.9.9'})).toThrow();}
 for(const patch of [{bindingKey:'short'},{hostId:'bad host'},{token:'public\nheader'},{token:''},{additional:'unknown'}])expect(load({...profile,...patch})).toThrow();
});
