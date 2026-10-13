import {useEffect,useRef,useState} from "react";
import type {PersonalArtifactVersion} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import {artifactBytes,artifactPreviewKind} from "./personal-artifact-bytes.js";

/** An explicit pair of immutable versions. Reading does not accept or disclose to an Agent. */
export function PersonalArtifactCompare({client,versions}:{client:OwnerClient;versions:PersonalArtifactVersion[]}) {
  const [left,setLeft]=useState(""),[right,setRight]=useState("");
  const [texts,setTexts]=useState<[string,string]|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null),generation=useRef(0);
  function clear(){generation.current++;active.current?.abort();active.current=null;setTexts(null);setError("");setBusy(false);}
  useEffect(()=>{const hidden=()=>{if(document.hidden)clear();};document.addEventListener("visibilitychange",hidden);return()=>{generation.current++;active.current?.abort();document.removeEventListener("visibilitychange",hidden);};},[]);
  const a=versions.find(v=>v.id===left),b=versions.find(v=>v.id===right);
  async function read(){
    if(!a||!b||a.id===b.id||busy)return;
    clear();const controller=new AbortController(),ticket=generation.current;active.current=controller;setBusy(true);
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
    try{
      const result:string[]=[];
      for(const version of [a,b]){
        if(artifactPreviewKind(version.mimeType)!=="text"||version.byteLength>1024*1024)throw new Error("并排文字比较支持每版不超过 1 MiB 的文本；其他格式请分别预览固定版本。");
        const bytes=await artifactBytes(client,version,signal);
        try{if(signal.aborted||generation.current!==ticket)return;result.push(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}finally{bytes.fill(0);}
      }
      if(generation.current===ticket&&!signal.aborted)setTexts([result[0]!,result[1]!]);
    }catch(cause){if(generation.current===ticket){setTexts(null);setError(cause instanceof Error?cause.message:"比较未完成");}}
    finally{if(generation.current===ticket){active.current=null;setBusy(false);}}
  }
  return <section aria-label="固定版本比较" className="artifact-comparison">
    <h3>把两个版本放在一起</h3><p>明确选择两版。新版到达不会替换这次比较，也不会自动验收。</p>
    <div className="artifact-compare-selectors">{([left,right] as const).map((value,index)=><label key={index}>{index===0?"左侧版本":"右侧版本"}<select value={value} onChange={event=>{clear();(index===0?setLeft:setRight)(event.target.value);}}><option value="">选择版本</option>{versions.map(v=><option key={v.id} value={v.id}>第 {v.number} 版 · {v.fileName}</option>)}</select></label>)}</div>
    {a&&b&&a.id!==b.id&&<><div className="artifact-compare-columns">{[a,b].map(v=><div key={v.id}><strong>第 {v.number} 版</strong><p>{v.source.producer} · {v.byteLength.toLocaleString()} 字节</p><code>{v.sha256}</code></div>)}</div><p>{a.sha256===b.sha256?"两版文件内容相同（哈希一致）。":"两版内容哈希不同。"}</p></>}
    <button className="btn" disabled={!a||!b||a.id===b.id||busy} onClick={()=>void read()}>{busy?"核验两版内容…":"读取并排文字"}</button>
    {busy&&<button className="btn" onClick={clear}>取消读取</button>}
    {texts&&a&&b&&<div className="artifact-compare-columns">{texts.map((text,index)=><section key={index} aria-label={`${index===0?"左":"右"}侧第 ${index===0?a.number:b.number} 版正文`}><h4>第 {index===0?a.number:b.number} 版</h4><pre tabIndex={0}>{text}</pre></section>)}</div>}
    <p role="alert">{error}</p>
  </section>;
}
