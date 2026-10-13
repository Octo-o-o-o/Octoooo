import { expect, it } from "vitest";
import { readStoredZip, storeZip } from "../apps/web/src/presentation/zip.js";
it("studio round-trips original project bytes but refuses corrupt and traversal entries before decode", () => {
  const files = [{ name: "project.json", data: new TextEncoder().encode('{"schema":"sprite-project-v1"}') }, { name: "source-idle.png", data: new Uint8Array([137, 80, 78, 71]) }];
  const packed = storeZip(files); expect(readStoredZip(packed)).toEqual(files);
  const corrupt = packed.slice(); corrupt[45] = corrupt[45]! ^ 1; expect(() => readStoredZip(corrupt)).toThrow("校验");
  expect(() => readStoredZip(storeZip([{ name: "../escape", data: new Uint8Array() }]))).toThrow("名称");
  expect(() => readStoredZip(storeZip([files[0]!, files[0]!]))).toThrow("名称");
  const compressed = packed.slice(); new DataView(compressed.buffer).setUint16(8, 8, true); expect(() => readStoredZip(compressed)).toThrow("未压缩");
});
