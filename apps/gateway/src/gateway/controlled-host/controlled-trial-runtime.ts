import type {ConnectionTrialRuntime} from '../../adapters/sqlite/connection-trial-types.js';
import type {ConnectionRuntimePort,PersonalConnection} from '../../modules/shared/connection-types.js';
/** Routes existing trial authority by a uniquely installed internal profile;
 * does not manufacture a grant or infer a scope from the provider label. */
export function composeControlledTrials(runtimes:ReadonlyArray<ConnectionRuntimePort&ConnectionTrialRuntime>):ConnectionTrialRuntime{
 const choose=(c:Readonly<PersonalConnection>)=>{
  const matching=runtimes.filter(runtime=>{try{const profile=runtime.profile(c.profileId);return profile.hostId===c.hostId&&profile.provider===c.provider;}catch{return false;}});
  if(matching.length!==1)throw Error('Trial runtime is unavailable or ambiguous');return matching[0]!;
 };
 return {binding:c=>choose(c).binding(c),observationBinding:c=>{const runtime=choose(c);return runtime.observationBinding?runtime.observationBinding(c):runtime.binding(c);},models:(c,signal)=>choose(c).models(c,signal),execute:(c,payload,guard,signal,delivery)=>choose(c).execute(c,payload,guard,signal,delivery),observeTrial:(c,receipt,guard)=>choose(c).observeTrial(c,receipt,guard)};
}
