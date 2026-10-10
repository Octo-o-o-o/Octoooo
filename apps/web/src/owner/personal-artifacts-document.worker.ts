import {officePreview} from "./personal-artifacts-document.js";
self.onmessage=async(event:MessageEvent<ArrayBuffer>)=>{const bytes=new Uint8Array(event.data);try{self.postMessage({text:await officePreview(bytes)});}catch(error){self.postMessage({error:error instanceof Error?error.message:"文档预览失败。"});}finally{bytes.fill(0);}};
