/** Bounded, passive Office text projection. No XML DOM, relationships, images, links, macros or formula evaluation. */
const maxExpanded=8*1024*1024, maxEntry=2*1024*1024;
const decode=new TextDecoder("utf-8",{fatal:true});
const maxOutput=8*1024*1024;
class PreviewText {
  private readonly parts:string[]=[];
  private length=0;
  add(text:string):void {
    if(text.length>maxOutput-this.length)throw new Error("文档预览输出超出安全限额。");
    this.length+=text.length;this.parts.push(text);
  }
  finish():string{return this.parts.join("");}
}
export function officeText(xml:string):string {
  if(/<!DOCTYPE|<!ENTITY|<\?|<!\[CDATA\[/i.test(xml.replace(/^<\?xml[^?]*\?>/,"")))throw new Error("文档包含不支持的 XML 指令。");
  return xml.replace(/<[^>]*>/g,"").replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi,(_,entity:string)=>{
    if(entity.startsWith("#")){const n=entity[1]==="x"?parseInt(entity.slice(2),16):Number(entity.slice(1));if(!Number.isSafeInteger(n)||n<32&&n!==9&&n!==10&&n!==13||n>0x10ffff||n>=0xd800&&n<=0xdfff)throw new Error("XML 字符无效。");return String.fromCodePoint(n);}
    return ({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"} as Record<string,string>)[entity.toLowerCase()]!;
  });
}
export async function officePreview(bytes:Uint8Array):Promise<string>{
  if(bytes.byteLength>32*1024*1024)throw new Error("文档预览限 32 MiB。");
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=(o:number)=>view.getUint16(o,true),u32=(o:number)=>view.getUint32(o,true);
  let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break;}
  if(end<0||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10))throw new Error("不支持此文档容器。");
  const count=u16(end+10),centralSize=u32(end+12);let offset=u32(end+16),expanded=0;
  if(count<1||count>256||offset+centralSize!==end)throw new Error("文档目录超出安全限额。");
  const entries=new Map<string,{method:number;size:number;compressed:number;offset:number;crc:number}>();
  for(let i=0;i<count;i++){
    if(offset+46>end||u32(offset)!==0x02014b50)throw new Error("文档目录损坏。");
    const flags=u16(offset+8),method=u16(offset+10),crc=u32(offset+16),compressed=u32(offset+20),size=u32(offset+24),nameLen=u16(offset+28),extra=u16(offset+30),comment=u16(offset+32),local=u32(offset+42);
    if(offset+46+nameLen+extra+comment>end||flags&1||![0,8].includes(method)||size>maxEntry||(expanded+=size)>maxExpanded||compressed>32*1024*1024)throw new Error("文档压缩内容超出安全限额。");
    const name=decode.decode(bytes.subarray(offset+46,offset+46+nameLen));
    if(!name||name.startsWith("/")||name.includes("\\")||name.split("/").includes("..")||entries.has(name)||/vbaProject|activeX|embeddings\//i.test(name))throw new Error("文档含不支持的主动或重复内容。");
    entries.set(name,{method,size,compressed,offset:local,crc});offset+=46+nameLen+extra+comment;
  }
  if(offset!==end)throw new Error("文档目录长度不匹配。");
  async function read(name:string):Promise<string>{
    const entry=entries.get(name);if(!entry)return "";const o=entry.offset;
    if(o+30>u32(end+16)||u32(o)!==0x04034b50||u16(o+6)&1||u16(o+8)!==entry.method)throw new Error("文档数据头无效。");
    const start=o+30+u16(o+26)+u16(o+28);
    if(decode.decode(bytes.subarray(o+30,o+30+u16(o+26)))!==name||start+entry.compressed>u32(end+16))throw new Error("文档条目不匹配。");
    const compressed=bytes.slice(start,start+entry.compressed);let clear:Uint8Array=compressed;
    if(entry.method===8){const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();const parts:Uint8Array[]=[];let size=0;
      try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>entry.size||size>maxEntry)throw new Error("文档解压大小超限。");parts.push(next.value);}clear=new Uint8Array(size);let at=0;for(const part of parts){clear.set(part,at);at+=part.length;part.fill(0);}}finally{await reader.cancel();reader.releaseLock();}}
    try{if(clear.length!==entry.size||crc32(clear)!==entry.crc)throw new Error("文档条目校验失败。");const xml=decode.decode(clear);officeText(xml);return xml;}finally{clear.fill(0);compressed.fill(0);}
  }
  if(entries.has("word/document.xml")){const xml=await read("word/document.xml");return officeText(xml.replace(/<\/w:p>/g,"\n").replace(/<w:tab\s*\/>/g,"\t").replace(/<w:br\s*\/>/g,"\n"));}
  const slides=[...entries.keys()].filter(name=>/^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a,b)=>Number(a.match(/\d+/)![0])-Number(b.match(/\d+/)![0]));
  if(slides.length){const output=new PreviewText();for(let i=0;i<slides.length;i++){if(i)output.add("\n\n");output.add(`第 ${i+1} 页\n`);output.add(officeText((await read(slides[i]!)).replace(/<\/a:p>/g,"\n")));}return output.finish();}
  const sheets=[...entries.keys()].filter(name=>/^xl\/worksheets\/sheet\d+\.xml$/.test(name));
  if(sheets.length){const shared=await read("xl/sharedStrings.xml"),strings=[...shared.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(match=>officeText(match[1]!)),output=new PreviewText();
    for(let i=0;i<sheets.length;i++){
      const name=sheets[i]!,xml=await read(name);if(i)output.add("\n\n");output.add(name+"\n");let rowIndex=0;
      for(const row of xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)){
        if(rowIndex++)output.add("\n");let cellIndex=0;
        for(const cell of row[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){
          const value=cell[2]!.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]??"";
          const text=/\bt=["']s["']/.test(cell[1]!)?(strings[Number(value)]??"[无效共享值]"):/\bt=["']inlineStr["']/.test(cell[1]!)?officeText(cell[2]!.match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/)?.[1]??""):officeText(value);
          if(cellIndex++)output.add("\t");
          output.add((cell[1]!.match(/\br=["']([A-Z]+[0-9]+)["']/)?.[1]??"?")+": ");
          output.add(text);if(/<f\b/.test(cell[2]!))output.add("（公式缓存值，未计算）");
        }
      }
    }return output.finish();}
  throw new Error("此文件不是支持的 Word、Excel 或 PowerPoint 文档。");
}
function crc32(bytes:Uint8Array):number{let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
