import {join} from "node:path";
import {assertSafeReadableFile,hashRegularFileNoFollow,readPrivateFileSync} from "./private-fs.js";

/** The expected digest comes from the immutable, journal-bound candidate env.
 * A receipt in an arbitrary directory is not an activation capability. */
export function verifyPreparedRestoreReceipt(directory:string,expectedDigest:string|undefined):void {
  const path=join(directory,"restore.json");
  if(!expectedDigest||!/^[a-f0-9]{64}$/.test(expectedDigest)||assertSafeReadableFile(path).size>4*1024*1024||hashRegularFileNoFollow(path).sha256!==expectedDigest)throw Error("恢复回执缺失或已变化，请重新准备副本");
  const receipt=JSON.parse(readPrivateFileSync(path)) as {version?:unknown;files?:unknown};
  if(receipt.version!==2||!receipt.files||typeof receipt.files!=="object"||Array.isArray(receipt.files))throw Error("恢复回执版本无效");
  const files=receipt.files as Record<string,{bytes?:unknown;sha256?:unknown}>;
  if(!Object.hasOwn(files,"octoooo.sqlite")||!Object.hasOwn(files,"events.jsonl")||Object.keys(files).length>10002)throw Error("恢复文件范围无效");
  for(const [name,file] of Object.entries(files)){
    if(!/^(?:octoooo\.sqlite|events\.jsonl|octoooo\.sqlite\.attachments\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/(?:0|[1-9][0-9]{0,3})\.chunk)$/.test(name)||!file||!Number.isSafeInteger(file.bytes)||Number(file.bytes)<0||typeof file.sha256!=="string"||!/^[a-f0-9]{64}$/.test(file.sha256))throw Error("恢复文件清单无效");
    const actual=hashRegularFileNoFollow(join(directory,name));
    if(actual.bytes!==file.bytes||actual.sha256!==file.sha256)throw Error("准备后恢复文件已变化；保留原资料，不切换");
  }
}
