import {createHash} from "node:crypto";
import {expect,it} from "vitest";
import type {PersonalArtifactVersion} from "@anyvia/contracts/types";
import type {OwnerClient} from "../apps/web/src/owner/client.js";
import {artifactBytes,artifactMemoryLimit,artifactPreviewKind} from "../apps/web/src/owner/personal-artifact-bytes.js";

it("UPGRADE.T11.947 artifact viewer verifies size and hash before creating any usable bytes",async()=>{
  const bytes=Buffer.from("verified result"),version={spaceId:"unified",attachmentId:"file",attachmentRevision:1,byteLength:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")} as PersonalArtifactVersion;
  let calls=0;
  const client={downloadAttachment:async()=>{calls++;return new Response(new Uint8Array(bytes));}} as unknown as OwnerClient;
  const signal=new AbortController().signal;
  expect(Buffer.from(await artifactBytes(client,version,signal))).toEqual(bytes);
  await expect(artifactBytes(client,{...version,sha256:"0".repeat(64)},signal)).rejects.toThrow("校验失败");
  await expect(artifactBytes(client,{...version,byteLength:bytes.length-1},signal)).rejects.toThrow("大小");
  await expect(artifactBytes(client,{...version,byteLength:bytes.length+1},signal)).rejects.toThrow("不完整");
  const prior=calls;await expect(artifactBytes(client,{...version,byteLength:artifactMemoryLimit+1},signal)).rejects.toThrow("32 MiB");expect(calls).toBe(prior);
  const aborted=new AbortController();aborted.abort();await expect(artifactBytes(client,version,aborted.signal)).rejects.toThrow("中断");
  for(const mime of ["text/html","image/svg+xml","text/markdown","text/csv"])expect(artifactPreviewKind(mime)).toBe("text");
  expect(artifactPreviewKind("application/pdf")).toBe("pdf");
  expect(artifactPreviewKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("office");
  for(const mime of ["application/vnd.ms-excel","application/javascript"])expect(artifactPreviewKind(mime)).toBe("unsupported");
});
