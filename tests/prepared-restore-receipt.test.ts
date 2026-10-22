import {tmpdir} from "node:os";
import {join} from "node:path";
import {rmSync,writeFileSync} from "node:fs";
import {it,expect} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {verifyPreparedRestoreReceipt} from "../apps/gateway/src/prepared-restore-receipt.js";

it.each(["events.jsonl","octoooo.sqlite.attachments/01234567-0123-4567-8123-0123456789ab/0.chunk"])("refuses selection after prepared %s changes",name=>{
  const root=mkdtempSync(join(tmpdir(),"anyvia-restore-receipt-"));
  try{
    const files:Record<string,{bytes:number;sha256:string}>={};
    for(const file of ["octoooo.sqlite","events.jsonl","octoooo.sqlite.attachments/01234567-0123-4567-8123-0123456789ab/0.chunk"]){
      const path=join(root,file);ensurePrivateDirectory(join(path,".."));writePrivateFileExclusive(path,"synthetic bytes");files[file]=hashRegularFileNoFollow(path);
    }
    const receipt=join(root,"restore.json");writePrivateFileExclusive(receipt,JSON.stringify({version:2,files}));
    const digest=hashRegularFileNoFollow(receipt).sha256;
    expect(()=>verifyPreparedRestoreReceipt(root,digest)).not.toThrow();
    writeFileSync(join(root,name),"changed bytes");
    expect(()=>verifyPreparedRestoreReceipt(root,digest)).toThrow("恢复文件已变化");
    files[name]=hashRegularFileNoFollow(join(root,name));writeFileSync(receipt,JSON.stringify({version:2,files}));
    expect(()=>verifyPreparedRestoreReceipt(root,digest)).toThrow("回执缺失或已变化");
    expect(()=>verifyPreparedRestoreReceipt(root,undefined)).toThrow("回执缺失或已变化");
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
