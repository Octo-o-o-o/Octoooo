import {deflateRawSync} from "node:zlib";
function crc(bytes:Buffer){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
export function officeZip(entries:Record<string,string>,compressed=true):Buffer{
 const locals:Buffer[]=[],central:Buffer[]=[];let offset=0;for(const [name,text]of Object.entries(entries)){const path=Buffer.from(name),raw=Buffer.from(text),data=compressed?deflateRawSync(raw):raw,header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(compressed?8:0,8);header.writeUInt32LE(crc(raw),14);header.writeUInt32LE(data.length,18);header.writeUInt32LE(raw.length,22);header.writeUInt16LE(path.length,26);locals.push(header,path,data);const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,6);dir.writeUInt16LE(compressed?8:0,10);dir.writeUInt32LE(crc(raw),16);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(raw.length,24);dir.writeUInt16LE(path.length,28);dir.writeUInt32LE(offset,42);central.push(dir,path);offset+=header.length+path.length+data.length;}
 const c=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(c.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,c,end]);
}

export function artifactPdf():Buffer {
 const stream="BT /F1 24 Tf 20 80 Td (Safe PDF result) Tj ET";
 const objects=["<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert('must not execute')) >> >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 120] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
 let text="%PDF-1.4\n";const offsets=[0];for(const [index,object]of objects.entries()){offsets.push(Buffer.byteLength(text));text+=`${index+1} 0 obj\n${object}\nendobj\n`;}const xref=Buffer.byteLength(text);text+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;return Buffer.from(text);
}
