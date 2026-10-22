export type LoadPaintSample = { task: string; frame: string; at: number };
export type LoadPaintMark = { start?: number; end?: number; pid?: number };
export type NativeLoadPaint = { frame: string; at: number; pid: number };

/** Evaluate one frozen original cohort, after pages freeze and tracingComplete.
 * Never manufacture a mark, Paint, task or a longer drain window. */
export function proveNativeLoadPaint(cohort: readonly string[], samples: readonly LoadPaintSample[], marks: ReadonlyMap<string, LoadPaintMark>, paints: readonly NativeLoadPaint[], trace: { overflow: boolean; completed: boolean; dataLoss: boolean }) {
  const expected = new Set(cohort), seen = new Set<string>(), duplicates: string[] = [], unexpected: string[] = [];
  const byFrame = new Map<string, number[]>();
  for (const paint of paints) { const key = `${paint.frame}:${paint.pid}`, times = byFrame.get(key) ?? []; times.push(paint.at); byFrame.set(key, times); }
  for (const times of byFrame.values()) times.sort((a, b) => a - b);
  const missingNative: string[] = [];
  for (const sample of samples) {
    if (seen.has(sample.task)) duplicates.push(sample.task); seen.add(sample.task);
    if (!expected.has(sample.task)) unexpected.push(sample.task);
    const mark = marks.get(sample.task);
    if (!mark || !Number.isFinite(mark.start) || !Number.isFinite(mark.end) || mark.end! < mark.start! || !Number.isFinite(mark.pid)) { missingNative.push(sample.task); continue; }
    const times = byFrame.get(`${sample.frame}:${mark.pid}`) ?? []; let low = 0, high = times.length;
    while (low < high) { const mid = (low + high) >>> 1; if (times[mid]! < mark.start!) low = mid + 1; else high = mid; }
    if (times[low] === undefined || times[low]! > mark.end!) missingNative.push(sample.task);
  }
  const missingSamples = [...expected].filter(id => !seen.has(id));
  return { complete: cohort.length > 0 && expected.size === cohort.length && !duplicates.length && !unexpected.length && !missingSamples.length && !missingNative.length && !trace.overflow && trace.completed && !trace.dataLoss, expected_samples: cohort.length, missing_samples: missingSamples, duplicate_samples: duplicates, unexpected_samples: unexpected, missing_native_paint: missingNative };
}
