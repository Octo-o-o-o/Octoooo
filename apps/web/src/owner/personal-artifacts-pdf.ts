import {getDocument,PDFWorker,AnnotationMode} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/** Decode in a dedicated worker, paint only PDF page operators. No scripting/annotation/link/form viewer is instantiated. */
export async function artifactPdfPreview(bytes:Uint8Array<ArrayBuffer>,signal:AbortSignal):Promise<{pages:Blob[];total:number}>{
  if(bytes.length>32*1024*1024)throw new Error("PDF 预览限 32 MiB。");
  const port=new Worker(workerUrl,{type:"module"}),worker=PDFWorker.create({port});
  const task=getDocument({data:bytes.slice(),worker,enableXfa:false,useWorkerFetch:false,useWasm:false,disableAutoFetch:true,disableStream:true,disableRange:true,disableFontFace:true,useSystemFonts:true,isImageDecoderSupported:false,maxImageSize:8*1024*1024,canvasMaxAreaInBytes:16*1024*1024,stopAtErrors:true});
  let expired=false;const abort=()=>{expired=true;void task.destroy();port.terminate();};const timer=setTimeout(abort,20000);signal.addEventListener("abort",abort,{once:true});
  try{
    if(signal.aborted){abort();throw new Error("PDF 预览已取消。");}
    const document=await task.promise,pages:Blob[]=[];
    for(let number=1;number<=Math.min(document.numPages,4);number++){
      if(expired||signal.aborted)throw new Error("PDF 预览已取消或超时。");const page=await document.getPage(number),natural=page.getViewport({scale:1});
      if(!Number.isFinite(natural.width)||!Number.isFinite(natural.height)||natural.width<=0||natural.height<=0)throw new Error("PDF 页面尺寸无效。");
      const scale=Math.min(1.5,1200/natural.width,1600/natural.height),viewport=page.getViewport({scale}),canvas=window.document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      try{await page.render({canvas,viewport,annotationMode:AnnotationMode.DISABLE}).promise;const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("PDF 页面无法显示。")),"image/png"));pages.push(blob);}finally{canvas.width=0;canvas.height=0;page.cleanup();}
    }
    if(expired||signal.aborted)throw new Error("PDF 预览已取消或超时。");return {pages,total:document.numPages};
  }finally{clearTimeout(timer);signal.removeEventListener("abort",abort);await task.destroy();worker.destroy();port.terminate();}
}
