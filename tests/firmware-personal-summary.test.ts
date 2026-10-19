import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {it} from "vitest";
it("native personal summary grants and bounds hold under ASan and UBSan",()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-summary-check-"));
 try{
  for(const capacity of [1,4]){
   const binary=join(directory,"summary-"+capacity+(process.platform==="win32"?".exe":""));
   execFileSync(process.env.CC??"cc",["-std=c11","-O1","-g","-fsanitize=address,undefined","-DOCTO_SUMMARY_CAPACITY="+capacity,"-Ifirmware/shared","-Iexamples/architecture/c-host/vendor","tests/firmware/personal-summary.c","firmware/shared/personal_summary.c","examples/architecture/c-host/vendor/cJSON.c","-o",binary],{timeout:30000});
   execFileSync(binary,[],{timeout:10000});
  }
 }finally{rmSync(directory,{recursive:true,force:true});}
});
