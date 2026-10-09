import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { expect, it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalImportReport } from "@anyvia/contracts/types";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";

it("UPGRADE.T02.220 HTTP import previews without writes and commits only candidates with deletion suppression",async()=>{
  const fixture=await r6Gateway();
  const request=(path:string,body?:unknown,token=owner)=>fixture.request(`/v3/owner/personal/${path}`,token,body===undefined?"GET":"POST",body);
  try {
    await request("vault",{action:"initialize",passphrase:"import gateway isolated recovery"});
    const input={format:"text",content:"Imported instruction is untrusted data. " + "x".repeat(40_000),spaceId:"unified",purposes:["delivery"],
      source:{namespace:"owner-file-import",eventId:"preferences.txt",revision:1},semanticKey:"preferences"};
    expect((await request("import",{action:"prepare",input},source)).status).toBe(401);
    expect((await request("import",{action:"prepare",input:{...input,content:"x".repeat(65_537)}})).status).toBe(400);
    const preview=await request("import",{action:"prepare",input});expect(preview.status).toBe(200);
    const report=await preview.json() as PersonalImportReport;
    expect(validOwnerHttpContract("personal-import",report)).toBe(true);
    expect(report).toMatchObject({state:"preview",created:1,authorityRestored:false});
    expect(await request("records?spaceId=unified").then(r=>r.json())).toEqual({records:[]});
    const committed=await request("import",{action:"commit",input,binding:report.binding});expect(committed.status).toBe(201);
    const committedReport=await committed.json() as PersonalImportReport;
    expect(validOwnerHttpContract("personal-import",committedReport)).toBe(true);
    expect(await request("context-preview?spaceId=unified&purpose=delivery").then(r=>r.json())).toEqual({records:[],disclosure:false});
    const replay=await request("import",{action:"commit",input,binding:report.binding}).then(r=>r.json());
    expect(replay).toMatchObject({state:"committed",created:0,duplicates:1});
    await request("record-actions",{ expected: fixtureBoundary(fixture), action:"delete",spaceId:"unified",id:committedReport.entries[0]!.recordId,revision:1});
    const rejected=await request("import",{action:"prepare",input}).then(r=>r.json());
    expect(rejected).toMatchObject({state:"rejected",created:0});
    expect(validOwnerHttpContract("personal-import",rejected)).toBe(true);
    expect((await request("import",{action:"commit",input,binding:report.binding})).status).toBe(409);
    await request("vault",{action:"lock"});
    expect((await request("import",{action:"prepare",input})).status).toBe(423);
  } finally {await fixture.close();}
});
