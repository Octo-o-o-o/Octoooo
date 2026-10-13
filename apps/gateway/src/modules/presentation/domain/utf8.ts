export const SPEECH_MAX_BYTES = 300;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 按字素截断，不切开 UTF-8 码点或组合字符。超出部分不称为已完整朗读。 */
export function utf8Bound(text: string, maxBytes = SPEECH_MAX_BYTES): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text) <= maxBytes) return { text, truncated: false };
  const ellipsis = "…";
  const mark = Buffer.byteLength(ellipsis);
  const limit = maxBytes - mark;
  if (limit <= 0) return { text: "", truncated: true };
  let out = "";
  let used = 0;
  for (const { segment } of segmenter.segment(text)) {
    const size = Buffer.byteLength(segment);
    if (used + size > limit) break;
    out += segment;
    used += size;
  }
  return { text: `${out}${ellipsis}`, truncated: true };
}
