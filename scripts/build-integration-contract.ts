import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { integrationDigest, integrationFixturesDigest } from '../protocol/src/integration-digest.js';
import { INTEGRATION_CONTRACT_VERSION, INTEGRATION_EXTENSIONS } from '../protocol/src/integration.js';
import {integrationHistoryArchives,readIntegrationHistoryArchive} from '../protocol/src/integration-history-runtime.js';
const root = resolve(import.meta.dirname, '..');
const output = resolve(process.argv[2] ?? join(root, `artifacts/anyvia-octodesk-integration/contract/${INTEGRATION_CONTRACT_VERSION}`));
if (existsSync(join(output, 'manifest.json'))) throw new Error('Frozen contract output already exists; use an explicit new candidate directory');
mkdirSync(output, { recursive: true });
const hash = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
const schemaHashes = Object.fromEntries(readdirSync(join(root, 'protocol/docs/contracts/integration')).sort().map(name => [name, hash(join(root, 'protocol/docs/contracts/integration', name))]));
const schemaDigest = integrationDigest(schemaHashes);
const fixtures = JSON.parse(readFileSync(join(root, 'protocol/fixtures/integration/golden.json'), 'utf8'));
if (fixtures.schemaDigest !== schemaDigest) throw new Error('Golden vectors refer to another schema digest');
const previousVersion=String(fixtures.compatibility.previousDraft);
const previousCandidate=String(fixtures.compatibility.previousDraftCandidate??previousVersion);
if(!/^[a-zA-Z0-9.-]+$/.test(previousCandidate))throw new Error('Previous candidate directory invalid');
const previous=join(root,'artifacts/anyvia-octodesk-integration/contract',previousCandidate);
if(previousVersion===INTEGRATION_CONTRACT_VERSION||!existsSync(join(previous,'manifest.json')))throw new Error('Required previous frozen candidate missing');
const previousManifest=JSON.parse(readFileSync(join(previous,'manifest.json'),'utf8'));
if(previousManifest.contractVersion!==previousVersion||fixtures.compatibility.previousDraftManifestSha256&&hash(join(previous,'manifest.json'))!==fixtures.compatibility.previousDraftManifestSha256)throw new Error('Frozen previous candidate pin mismatch');
const compatibilityDirectory=join(output,'previous',previousVersion);mkdirSync(compatibilityDirectory,{recursive:true});
for(const name of ['manifest.json','schemas','fixtures',previousManifest.tarball])cpSync(join(previous,name),join(compatibilityDirectory,name),{recursive:true});
cpSync(join(root, 'protocol/docs/contracts/integration'), join(output, 'schemas'), { recursive: true });
cpSync(join(root, 'protocol/fixtures/integration'), join(output, 'fixtures'), { recursive: true });
const fixtureHashes = Object.fromEntries(readdirSync(join(output, 'fixtures')).sort().map(name => [name, hash(join(output, 'fixtures', name))]));
// Controlled source contains only the adapter; compiled validators and their
// licensed dependencies stay in a normally installed, hash-pinned npm package.
// Nothing imports this checkout or a neighboring repository at runtime.
const packageVersion=JSON.parse(readFileSync(join(root,'protocol/package.json'),'utf8')).version;
const sourceExport=(name:string,version:string)=>{
  const parts=version.split('.'),major=Number(parts[0]),minor=Number(parts[1]);if(major!==1||minor<12)return'';
  return`export * from '${name}/integration-memory-source';\n`+(minor>=13?`export * from '${name}/integration-memory-lifecycle';\n`:'')+(minor>=14?`export * from '${name}/integration-memory-source-transport';\n`:'')+(minor>=15?`export * from '${name}/integration-memory-private-exchange';\nexport * from '${name}/integration-memory-projection';\nexport * from '${name}/integration-model-catalog';\nexport * from '${name}/integration-memory-authority';\n`:'')+(minor>=18?`export * from '${name}/integration-memory-compiler';\n`:'')+(minor>=20?`export * from '${name}/integration-strong-auth';\n`:'')+(minor>=23?`export * from '${name}/integration-source-writers';\n`:'')+(minor>=24?`export * from '${name}/integration-pairing-disposition';\n`:'');
};
const runtime=(name:string,version:string,contractVersion:string,history=false)=>`import {createRequire} from 'node:module';\nimport {readFileSync} from 'node:fs';\nimport {dirname,join} from 'node:path';\nimport {INTEGRATION_CONTRACT_VERSION} from '${name}/integration';\nconst require=createRequire(import.meta.url);\nconst manifestPath=require.resolve('${name}/manifest.json');\nconst installed=JSON.parse(readFileSync(join(dirname(manifestPath),'package.json'),'utf8'));\nif(installed.name!=='@anyvia/contracts'||installed.version!==${JSON.stringify(version)}||INTEGRATION_CONTRACT_VERSION!==${JSON.stringify(contractVersion)})throw new Error('Pinned integration SDK mismatch');\nexport * from '${name}/integration';\nexport * from '${name}/integration-digest';\n${sourceExport(name,contractVersion)}${history?`export * from '${name}/integration-history';\n`:''}export {canonicalHost,parseHostBytes} from '${name}/host';\n`;
writeFileSync(join(output,'runtime.mjs'),runtime('@anyvia/contracts',packageVersion,INTEGRATION_CONTRACT_VERSION,true)+"export * from '@anyvia/contracts/host-integration-pairing-disposition';\n");
// Preserve every original export and package/version check. Only its module
// specifiers resolve the installed previous alias; never reconstruct a smaller
// wrapper and silently omit an original capability such as history readers.
const originalRuntime=readFileSync(join(previous,'runtime.mjs'),'utf8');
if(hash(join(previous,'runtime.mjs'))!==previousManifest.runtimeSha256)throw Error('Original previous runtime pin mismatch');
cpSync(join(previous,'runtime.mjs'),join(compatibilityDirectory,'runtime.original.mjs'));
const previousRuntime=originalRuntime.replaceAll("from '@anyvia/contracts/","from '@anyvia/contracts-previous/").replaceAll("require.resolve('@anyvia/contracts/","require.resolve('@anyvia/contracts-previous/");
writeFileSync(join(compatibilityDirectory,'runtime.mjs'),previousRuntime);
for (const name of ['validate.mjs', 'reference-peer.mjs', 'README.md']) cpSync(join(root, 'protocol/integration', name), join(output, name));
cpSync(join(root,'protocol/docs/integration-source-authority-next.md'),join(output,'source-authority-profile.md'));
cpSync(join(root,'protocol/docs/integration-native-memory-scope-next.md'),join(output,'integration-native-memory-scope-next.md'));
cpSync(join(root,'protocol/docs/integration-strong-authentication.md'),join(output,'integration-strong-authentication.md'));
cpSync(join(root,'protocol/docs/integration-plan-lease.md'),join(output,'integration-plan-lease.md'));
cpSync(join(root,'protocol/docs/integration-artifact-source.md'),join(output,'integration-artifact-source.md'));
cpSync(join(root,'protocol/docs/integration-source-writers.md'),join(output,'integration-source-writers.md'));
cpSync(join(root,'protocol/docs/integration-pairing-disposition.md'),join(output,'integration-pairing-disposition.md'));
cpSync(join(root,'protocol/docs/integration-pairing-recovery.md'),join(output,'integration-pairing-recovery.md'));
cpSync(join(root,'protocol/fixtures/host-integration-pairing-file.json'),join(output,'host-pairing-fixtures.json'));
const npm = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const pack = JSON.parse(execFileSync(process.execPath, [npm, 'pack', join(root, 'protocol/generated'), '--ignore-scripts', '--json', '--pack-destination', output], { encoding: 'utf8', cwd: root }).trim());
const tarball = String(pack[0].filename);
const artifactPackage={name:'@anyvia/integration-contract-artifact',version:INTEGRATION_CONTRACT_VERSION,private:true,type:'module',engines:{node:'>=22.13 <23'},dependencies:{'@anyvia/contracts':'file:./'+tarball,'@anyvia/contracts-previous':'file:./previous/'+previousVersion+'/'+previousManifest.tarball,ajv:'8.20.0','ajv-formats':'3.0.1'}};
writeFileSync(join(output,'package.json'),JSON.stringify(artifactPackage,null,2)+'\n');
execFileSync(process.execPath,[npm,'install','--package-lock-only','--ignore-scripts','--no-audit','--no-fund'],{cwd:output,stdio:'pipe',timeout:120000});
// This candidate gets its own installation. node_modules is not a distributable
// artifact and is never copied to another machine or source checkout.
execFileSync(process.execPath,[npm,'ci','--ignore-scripts','--no-audit','--no-fund'],{cwd:output,stdio:'pipe',timeout:120000});
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const dirtyFiles = git('ls-files', '-m', '-o', '--exclude-standard', '-z').split('\0').filter(Boolean).sort();
const dirtyManifest = Object.fromEntries(dirtyFiles.map(name => [name, existsSync(join(root, name)) ? hash(join(root, name)) : null]));
const manifest = { format: 'anyvia.integration.contract-artifact/1', contractVersion: INTEGRATION_CONTRACT_VERSION, schemaDigest, schemaHashes, fixturesDigest: integrationDigest(fixtureHashes), fixtureHashes, packageVersion: JSON.parse(readFileSync(join(root, 'protocol/package.json'), 'utf8')).version, tarball, tarballSha256: hash(join(output, tarball)), runtimeSha256: hash(join(output, 'runtime.mjs')), sourceCommit: git('rev-parse', 'HEAD').trim(), dirtyManifest, dirtyManifestDigest: integrationDigest(dirtyManifest), specRevision: { contract: hash(join(root, 'docs/plan/2026-10-22-octodesk-full-integration/00-INTEGRATION-CONTRACT.md')), protocol: hash(join(root, 'docs/plan/2026-10-22-octodesk-full-integration/01-PROTOCOL-RESEARCH.md')) }, extensionUris: INTEGRATION_EXTENSIONS, versions: { a2a: '1.0.0', mcp: '2026-07-28', host: ['anyvia.host/1', 'anyvia.host/2'], integrationIpc: 'anyvia.integration.ipc/1' }, compatibility: fixtures.compatibility, evidence: { nativeExecution: 'NOT_RUN', referencePeer: 'PROTOCOL_ONLY', jointAcceptance: 'NOT_RUN' } };
manifest.fixturesDigest = integrationFixturesDigest(Object.fromEntries(Object.keys(fixtureHashes).map(name => [name, JSON.parse(readFileSync(join(output, 'fixtures', name), 'utf8'))])));
Object.assign(manifest,{dependencyPolicy:'EXACT_NORMAL_NPM_DEPENDENCIES_NO_BUNDLED_THIRD_PARTY_SOURCE',packageJsonSha256:hash(join(output,'package.json')),dependencyLockSha256:hash(join(output,'package-lock.json')),previousCandidate:{version:previousVersion,originalRuntimeSha256:hash(join(previous,'runtime.mjs')),runtimeAdaptation:'ORIGINAL_RUNTIME_IMPORT_SPECIFIERS_REBOUND_ALL_EXPORTS_PRESERVED',manifestSha256:hash(join(previous,'manifest.json')),runtimeSha256:hash(join(compatibilityDirectory,'runtime.mjs')),decoder:'ORIGINAL_TARBALL_ALIAS',packageAlias:'@anyvia/contracts-previous',policy:'STRICT_OLD_DECODER_FOR_RECEIPTS_AND_DRAIN_NO_CONSTRAINT_DOWNGRADE'}});
Object.assign(manifest,{history:{policy:'ORIGINAL_STRICT_SCHEMA_RECEIPTS_QUERY_DRAIN_ONLY_NO_NEW_ADMISSION',archives:Object.fromEntries(Object.entries(integrationHistoryArchives).map(([version,manifestSha256])=>[version,{manifestSha256,schemaDigest:readIntegrationHistoryArchive(version as keyof typeof integrationHistoryArchives).manifest.schemaDigest}]))}});
Object.assign(manifest,{supplementaryDocuments:{'integration-pairing-recovery.md':hash(join(output,'integration-pairing-recovery.md')),'host-pairing-fixtures.json':hash(join(output,'host-pairing-fixtures.json')),'integration-pairing-disposition.md':hash(join(output,'integration-pairing-disposition.md')),'integration-source-writers.md':hash(join(output,'integration-source-writers.md')),'integration-artifact-source.md':hash(join(output,'integration-artifact-source.md')),'integration-plan-lease.md':hash(join(output,'integration-plan-lease.md')),'integration-strong-authentication.md':hash(join(output,'integration-strong-authentication.md')),'source-authority-profile.md':hash(join(output,'source-authority-profile.md')),'integration-native-memory-scope-next.md':hash(join(output,'integration-native-memory-scope-next.md'))},memoryPrivateProfile:{uri:'anyvia.integration.memory-source-exchange/2',originalClosedNativeReader:'REQUIRED',actualUseBoundaryDigest:'REQUIRED',originalSourceAndReceivingAuthorityChecks:'REQUIRED',nativeIndependentMemory:'NAMESPACE_AND_ORIGINAL_ACTION_JOURNAL_NO_WORKSPACE_OR_TASK',productActivation:'NOT_ASSERTED'}});
Object.assign(manifest,{namespaceTargetProfile:{kind:'native_memory_namespace_set',workspaceId:null,operationVariants:fixtures.namespaceTarget?.commands.length??0,rejectedExecutionDomainConversions:fixtures.namespaceTarget?.negativeCommands.length??0,tupleCodec:'integrationNamespaceIdentities',setCodec:'integrationNamespaceSetDigest',signatureBinding:'ORIGINAL_PAIRING_INVITE_NATIVE_APPROVAL_INVITE_DIGEST_AND_SHORT_HOST2_TICKET',nativeAclAndSourcePermission:'REQUIRED_ON_EVERY_READ_WRITE_AND_REPLAY',productActivation:'NOT_ASSERTED'}});
Object.assign(manifest,{strongAuthenticationProfile:{operations:fixtures.strongAuthentication?.cases.map((c:{command:{operation:string}})=>c.command.operation)??[],owner:'ORIGINAL_CONSUMED_WEBAUTHN_CHALLENGE',nativeAdmission:'ATOMIC_ORIGINAL_JOURNAL_AND_ONCE_CONSUMPTION_REQUIRED',ipc:['strongRequests','strongResponse'],hostJournal:'SEPARATE_ENCRYPTED_ADDITIVE_V1',productActivation:'NOT_ASSERTED'}});
Object.assign(manifest,{hostPairingRecoveryProfile:{format:'anyvia.host.integration-pairing-disposition/1',originalSourceVersion:16,protocolWireUnchanged:true,currentAndRetainedSignatureChecks:'REQUIRED',newOriginalGrant:'SEPARATELY_CONFIRMED_LINKED_CHILD_INTENT',productActivation:'NOT_ASSERTED'}});
if (fixtures.capabilities.fixturesDigest !== manifest.fixturesDigest) throw new Error('Golden capability fixture digest must match the normalized fixture digest');
writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ output, schemaDigest, fixturesDigest: manifest.fixturesDigest, tarball, tarballSha256: manifest.tarballSha256 }));
