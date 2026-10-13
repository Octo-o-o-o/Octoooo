import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContract, validateContractAtVersion, normalizeActivity11 } from '@anyvia/contracts';
import { validR6Contract, validDeviceHttpContract } from '@anyvia/contracts/r6';
const entry = fileURLToPath(import.meta.resolve('@anyvia/contracts'));
const root = dirname(dirname(entry));
assert(realpathSync(root).startsWith(realpathSync(process.cwd()) + sep), 'package must live in consumer cwd');
const load = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const manifest = load('manifest.json');
for (const [name, expected] of Object.entries(manifest.outputs)) {
  assert.equal(createHash('sha256').update(readFileSync(join(root, name))).digest('hex'), expected, name);
}
const walk = (folder) => readdirSync(folder,{withFileTypes:true}).flatMap((entry) => entry.isDirectory() ? walk(join(folder,entry.name)) : [join(folder,entry.name)]);
for(const file of walk(root)) {
  assert(!relative(realpathSync(root),realpathSync(file)).startsWith('..'), 'external symlink');
  if(/\.(js|json|ts)$/.test(file)) assert(!readFileSync(file,'utf8').includes('/Users/'), `private path ${file}`);
}
let count = 0;
for (const vector of load('fixtures/architecture/validation.json')) {
  const value = load('fixtures/' + vector.fixture);
  assert.equal(validateContract(vector.contract, value).valid, vector.valid, vector.id);
  if(vector.normalizeThenValid) assert.equal(validateContract(vector.contract,normalizeActivity11(value)).valid,true);
  count++;
}
const httpVectors = load('fixtures/architecture/http-responses.json');
for (const vector of httpVectors) assert.equal(validDeviceHttpContract(vector.contract, vector.value), vector.valid, vector.contract);
const activity = load('fixtures/contracts/1.1.0/activity-summary-high-sens-actions.json');
assert.equal(validateContract('activity', {...activity, schema_version:'9.0.0'}).valid,false);
assert.equal(validateContract('activity', {...activity, unexpected:true}).valid,false);
assert.equal(validateContractAtVersion('activity','1.0.0',activity).valid,false);
const inventory={schema_version:'1.1.0',providers:[{id:'fixture',owner:'owner',kind:'cloud',always_on:'yes',input:['event'],output:['event'],compute:'limited',integration_mode:'native',integration_reliability:'high',allowlisted:true}]};
assert.equal(validateContract('provider-inventory',inventory).valid,true);
const duplicate={...inventory,providers:[...inventory.providers,{...inventory.providers[0],allowlisted:false}]};
assert(validateContract('provider-inventory',duplicate).errors.some(e=>e.keyword==='uniqueBy'));
const duplicateAction=load('fixtures/contracts/1.1.0/activity-duplicate-action-ids.json');
assert(validateContract('activity',duplicateAction).errors.some(e=>e.keyword==='uniqueBy'));
const routing=load('fixtures/contracts/1.1.0/event-routing-decided-keyset-mismatch.json');
assert(validateContract('event-envelope',routing).errors.some(e=>e.keyword==='keysetEqualsTargets'));
const pages=load('fixtures/shared/snapshot-pages.json');
for(const page of pages) assert(validR6Contract('snapshot-page',page));
assert(validR6Contract('delta-page',load('fixtures/shared/delta-read.json')));
assert(!validR6Contract('snapshot-page',{...pages[0],surprise:true}));
assert(!validR6Contract('snapshot-page',{...pages[0],schema_version:'1.3.0'}));
console.log(JSON.stringify({node:'pass',validationFixtures:count,httpResponseFixtures:httpVectors.length,manifestFiles:Object.keys(manifest.outputs).length,entry:realpathSync(entry),cwd:realpathSync(process.cwd())}));
