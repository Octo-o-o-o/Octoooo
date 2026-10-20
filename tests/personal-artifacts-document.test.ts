import {expect,it} from "vitest";
import {officePreview,officeText} from "../apps/web/src/owner/personal-artifacts-document.js";
import {officeZip} from "./helpers/artifact-documents.js";
it("UPGRADE.T11.963 passive Office extraction rejects entities, macros, traversal and corruption",async()=>{
 expect(await officePreview(officeZip({"word/document.xml":'<?xml version="1.0"?><w:document><w:p><w:t>&lt;script&gt;literal&lt;/script&gt;</w:t></w:p></w:document>'}))).toBe("<script>literal</script>\n");
 expect(()=>officeText('<!DOCTYPE x [<!ENTITY external SYSTEM "https://example.test">]><x>&external;</x>')).toThrow("指令");
 for(const name of ["../word/document.xml","word/vbaProject.bin","word/embeddings/object.bin"]){await expect(officePreview(officeZip({[name]:"x"}))).rejects.toThrow("主动");}
 const corrupt=officeZip({"word/document.xml":"<w:p>text</w:p>"});corrupt[50]=corrupt[50]!^1;await expect(officePreview(corrupt)).rejects.toThrow();
 await expect(officePreview(officeZip({"word/document.xml":"a".repeat(2*1024*1024+1)}))).rejects.toThrow("限额");
});
it("UPGRADE.T11.964 spreadsheet shows cached values and slide text without evaluating formulas or links",async()=>{
 const result=await officePreview(officeZip({"xl/worksheets/sheet1.xml":'<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="C1"><f>HYPERLINK("https://bad.test")</f><v>42</v></c></row></worksheet>',"xl/sharedStrings.xml":"<sst><si><t>hello</t></si></sst>"}));expect(result).toContain("A1: hello\tC1: 42（公式缓存值，未计算）");expect(result).not.toContain("bad.test");
 expect(await officePreview(officeZip({"ppt/slides/slide1.xml":"<p:sld><a:p><a:t>First page</a:t></a:p></p:sld>"}))).toContain("第 1 页\nFirst page");
});
it("rejects repeated spreadsheet shared values before expanded output exceeds its budget", async () => {
 const shared="x".repeat(65536);
 const cell='<c r="A1" t="s"><v>0</v></c>';
 const bytes=officeZip({"xl/sharedStrings.xml":`<sst><si><t>${shared}</t></si></sst>`,"xl/worksheets/sheet1.xml":`<worksheet><row>${cell.repeat(129)}</row></worksheet>`});
 expect(bytes.length).toBeLessThan(32768);
 await expect(officePreview(bytes)).rejects.toThrow("输出超出安全限额");
});
