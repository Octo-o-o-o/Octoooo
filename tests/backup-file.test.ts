import {randomBytes} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {rmSync,readdirSync,readFileSync,statSync} from "node:fs";
import {it,expect,vi} from "vitest";
import {BackupFileWork} from "../apps/gateway/src/backup-file-work.js";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {loadConfig} from "../apps/gateway/src/config.js";
import {backupFileCommand,cleanupBackupFile} from "../apps/gateway/src/backup-file.js";
const inner="public fixture original vault phrase",outer="public fixture independent archive phrase";
it("standalone encrypted file verifies both phrases before selecting any database",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-backup-file-")),database=join(home,"db.sqlite"),events=join(home,"events.jsonl"),envFile=join(home,"gateway.env"),store=new Store(database),vault=new PersonalVault(store.database);
 try{
  const env={OCTO_HOST:"127.0.0.1",OCTO_PORT:"18787",OCTO_OWNER_TOKEN:randomBytes(32).toString("hex"),OCTO_SOURCE_TOKEN:randomBytes(32).toString("hex"),OCTO_DB_PATH:database,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),"devices.yaml")};
  writePrivateFileExclusive(events,"");writePrivateFileExclusive(envFile,Object.entries(env).map(([k,v])=>`${k}=${v}`).join("\n"));await vault.initialize(inner);
  const config=loadConfig(env,home,{envFile,resourcesRoot:process.cwd()}),path=join(home,"saved.avb"),original=hashRegularFileNoFollow(envFile).sha256;
  const result=await backupFileCommand(home,config,{action:"export",path,phrase:outer,confirmation:outer});expect(result.status).toBe("exported");
  const exportedJob=readdirSync(join(home,"backup-file-jobs"))[0]!;
  const cleanup=JSON.parse(readFileSync(join(home,"backup-file-jobs",exportedJob,"cleanup.json"),'utf8'));expect(cleanup).toMatchObject({status:'contents_released',pending:[],retainedSource:null});
  const paths=readFileSync(join(home,"backup-file-jobs",exportedJob,"owned-files.jsonl"),'utf8').split('\n').filter(Boolean).map(line=>(JSON.parse(line) as {path:string}).path);
  for(const file of paths){try{expect(statSync(file).size).toBe(0);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
  await expect(backupFileCommand(home,config,{action:"import",path,phrase:"wrong archive secret",vaultPhrase:inner})).rejects.toThrow(/口令/);
  await expect(backupFileCommand(home,config,{action:"import",path,phrase:outer,vaultPhrase:"wrong vault secret"})).rejects.toThrow(/尚未切换/);
  const restored=await backupFileCommand(home,config,{action:"import",path,phrase:outer,vaultPhrase:inner});expect(restored).toMatchObject({status:"verified",vaultPhraseVerified:true,sourceFreshness:"unknown",mode:"replace"});
  if('activationSourceDirectory' in restored){const id=restored.activationSourceDirectory.split(/[\\/]/).at(-2)!;expect(statSync(join(restored.activationSourceDirectory,'octoooo.sqlite')).size).toBeGreaterThan(0);expect(cleanupBackupFile(home,id).pending).toEqual([]);expect(statSync(join(restored.activationSourceDirectory,'octoooo.sqlite')).size).toBe(0);}
  expect(hashRegularFileNoFollow(envFile).sha256).toBe(original);
  const cleanupFailure=new Error('synthetic cleanup failure'),release=vi.spyOn(BackupFileWork.prototype,'release').mockImplementationOnce(()=>{throw cleanupFailure;});
  try{await expect(backupFileCommand(home,config,{action:'export',path,phrase:outer,confirmation:'different'})).rejects.toSatisfy((error:unknown)=>error instanceof AggregateError&&error.errors[1]===cleanupFailure&&error.cause===error.errors[0]&&String(error.cause).includes('两次'));}finally{release.mockRestore();}
  // A failed cleanup must still release the maintenance lease for the next operation.
  await expect(backupFileCommand(home,config,{action:"export",path,phrase:outer,confirmation:outer})).rejects.toThrow();
 }finally{vault.dispose();store.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);
