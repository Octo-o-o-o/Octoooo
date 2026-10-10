import {eraseDeviceArtifactGrants} from "./personal-device-artifacts-erasure.js";
import type Database from "better-sqlite3";
import type {PersonalArtifact,PersonalArtifactVersion} from "@anyvia/contracts/types";
import {ClientError} from "../../modules/shared/client-error.js";
interface ArtifactErasureVault {
  readCaseObjectForErasure<T>(spaceId:string,id:string):{revision:number;value:T}|null;
  eraseCaseObjectResidual(spaceId:string,id:string):void;
}
/** Read authenticated namespaces as well as projections; missing indexes cannot conceal retained content. */
export function eraseArtifactScope(db:Database.Database,vault:ArtifactErasureVault,scope:{artifactId?:string;caseId?:string;attachmentIds?:readonly string[]},time:number):void {
  if(!db.inTransaction)throw new Error("Artifact erasure requires transaction");
  const targets=new Set<string>(scope.artifactId?[scope.artifactId]:[]);
  for(const {value} of artifactVersions(db,vault))if((scope.caseId!==undefined&&value.source.caseId===scope.caseId)||scope.attachmentIds?.includes(value.attachmentId))targets.add(value.artifactId);
  eraseDeviceArtifactGrants(db,vault,targets,time);
  for(const version of artifactVersions(db,vault))if(targets.has(version.value.artifactId))vault.eraseCaseObjectResidual(version.value.spaceId,version.objectId);
  for(const id of targets){
    const row=db.prepare("SELECT space_id FROM personal_objects WHERE id=? AND envelope<>''").get(`artifact:${id}`) as {space_id:string}|undefined;
    if(row){const item=vault.readCaseObjectForErasure<PersonalArtifact>(row.space_id,`artifact:${id}`);if(!item||item.value.id!==id||item.value.spaceId!==row.space_id)throw new ClientError("成果删除身份损坏",422);vault.eraseCaseObjectResidual(row.space_id,`artifact:${id}`);}
    db.prepare("UPDATE personal_artifact_versions SET erased=1 WHERE artifact_id=?").run(id);
    db.prepare("UPDATE personal_artifacts SET erased=1,revision=revision+1 WHERE id=? AND erased=0").run(id);
    db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('artifact.erased',?,1,?)").run(id,time);
  }
}

function* artifactVersions(db:Database.Database,vault:ArtifactErasureVault):Generator<{objectId:string;value:PersonalArtifactVersion}>{
  let after="case-revision:artifact:";
  for(;;){
    const rows=db.prepare("SELECT id,space_id FROM personal_objects WHERE id>? AND id<? AND envelope<>'' ORDER BY id LIMIT 32").all(after,"case-revision:artifact:\uffff") as Array<{id:string;space_id:string}>;
    if(!rows.length)break;
    for(const row of rows){
      after=row.id;const item=vault.readCaseObjectForErasure<PersonalArtifactVersion>(row.space_id,row.id),value=item?.value;
      if(!value||item?.revision!==1||row.id!==`case-revision:artifact:${value.id}`||value.spaceId!==row.space_id||!value.source)throw new ClientError("成果删除归属损坏",422);
      yield {objectId:row.id,value};
    }
  }
  }

/** Removing one file must not silently erase every version of a referenced artifact. */
export function assertArtifactAttachmentUnreferenced(db:Database.Database,vault:ArtifactErasureVault,attachmentId:string):void {
  if(!db.inTransaction)throw new Error("Artifact reference check requires transaction");
  for(const {value} of artifactVersions(db,vault))if(value.attachmentId===attachmentId)throw new ClientError("此附件仍被成果引用。请先到成果库明确删除对应成果及全部版本记录，再删除原始附件；尚未删除任何内容。",409);
}
