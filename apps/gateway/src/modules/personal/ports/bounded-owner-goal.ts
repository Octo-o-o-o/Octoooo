import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalIntegrationScope} from '../../shared/personal-integration-scope.js';

/** Narrow Original encrypted-object/antirollback boundary. No execution or
 * authentication store can be replaced through this negative goal port. */
export interface OriginalBoundedOwnerGoalVault {
  usesDatabase(value:unknown):boolean;
  assertOwnerWriteBoundary(expected:PersonalWriteBoundary):void;
  readServiceObject<T>(kind:'integration',id:string):{revision:number;value:T}|null;
  writeServiceObject(kind:'integration',id:string,revision:number,value:unknown):void;
  assertIntegrationMemoryMetadata(id:string,revision:number,value:unknown):void;
  recordIntegrationMemoryMetadata(id:string,expected:PersonalWriteBoundary):void;
}
export interface PersonalBoundedOwnerGoalFence {
  usesDatabase(value:unknown):boolean;
  claim(scope:PersonalIntegrationScope,input:unknown,time:number):void;
  assert(scope:PersonalIntegrationScope,input:unknown):void;
  reservationRequired(scope:PersonalIntegrationScope,input:unknown):boolean;
}
