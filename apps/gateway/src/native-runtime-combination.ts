import {basename,dirname,join,resolve} from "node:path";
import {inspectPersistentPath} from "./private-fs.js";
import {currentNativeBootstrapIdentity} from "./native-bootstrap-observation.js";
import {RuntimeCombinationJournal} from "./runtime-combination-journal.js";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {verifyUpgradeRuntime} from "./upgrade-runtime-manifest.js";
import {resolveImportedBootstrapCombination} from "./runtime-combination-resolver.js";

/** The selected receipt is only a consistency pin for the already-executing
 * packaged image. The root and executable identity come from this installer's
 * own entrypoint and process.execPath, never from a candidate's JSON. */
export function currentNativeCombinationSource(home:string,gatewayRoot:string,installerUrl:string){
 const root=resolve(home);if(!inspectPersistentPath(join(root,"runtime-selection.sqlite")).exists)return null;
 const identity=currentNativeBootstrapIdentity(gatewayRoot,installerUrl),lease=acquireHomeMaintenanceLease(root);let journal:RuntimeCombinationJournal|undefined;
 try{
  journal=new RuntimeCombinationJournal(root);const selected=journal.current();if(!selected)throw Error("Runtime selection import is incomplete; original intent must be resumed");
  const runtime=selected.combination.runtime,path=runtime.manifestPath;
  if(runtime.kind!=="bundled-bootstrap"||runtime.root!==identity.root)throw Error("Trusted release selection is unavailable for this executing bootstrap");
  if(!path||basename(path)!=="manifest.json"||dirname(dirname(path))!==join(root,"runtime-observations")||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(basename(dirname(path))))throw Error("Current native observation receipt is outside the managed location");
  verifyUpgradeRuntime(identity.root,runtime.manifestSha256,{node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!},path);lease.assertCurrent();
  return {selectionId:selected.id,source:{root:identity.root,manifestSha256:runtime.manifestSha256,manifestPath:path}};
 }finally{try{journal?.close();}finally{lease.close();}}
}
/** Null only means the new ledger does not exist. Every invalid/pending ledger
 * throws and cannot fall back to the old environment pointer. */
export function resolveCurrentNativeCombination(home:string,gatewayRoot:string,installerUrl:string,restoreOperation?:string){
 const evidence=currentNativeCombinationSource(home,gatewayRoot,installerUrl);if(!evidence)return null;
 const selected=resolveImportedBootstrapCombination(home,evidence.source.root,evidence.source.manifestSha256,evidence.source.manifestPath,restoreOperation);
 if(!selected||selected.selectionId!==evidence.selectionId)throw Error("Native runtime selection changed during verification");
 return {...selected,source:evidence.source};
}
