import {PersonalIntegrationMemorySigning} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-signing.js';
import {composeMemoryOwnerIntents} from '../apps/gateway/src/gateway/personal-memory-owner-runtime.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
/** Real Original stores and production composition. Identity/Native/Recovery
 * inputs remain explicit fixtures; no model, physical UV or joint proof. */
export async function memoryOwnerFixture(){
 const f=await memorySourceFixture();
 const actor={...f.actor,scope:{...f.actor.scope,session:{id:'PUBLIC-owner-session',generation:'1'}}};
 const signing=new PersonalIntegrationMemorySigning(f.db,f.vault,f.actors,f.now),services={registry:f.registry,sources:f.sources,signing};
 const journal=()=>composeMemoryOwnerIntents(f.db,f.vault,f.actors,services,id=>{if(id!==f.connection.connectionId)throw Error('PUBLIC connection mismatch');return structuredClone(f.connection);},f.now);
 return{...f,actor,services,journal,ownerIntents:journal()};
}
