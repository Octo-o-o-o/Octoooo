/** Exact ordinary-text BPE count using the pinned js-tiktoken rank assets.
 * The lowest-rank adjacent pair is merged first; ties use its original byte
 * position, as in js-tiktoken 1.0.21 (MIT). A heap avoids rescanning every pair
 * after every merge. No decode table, private text cache or token cache. */
interface Ranks { pat_str: string; bpe_ranks: string }
interface Pair { rank: number; left: number; right: number; version: number }

export function createExactTokenCounter(ranks: Ranks): (text: string) => number {
  const pattern = ranks.pat_str;
  const vocabulary = new Map<string, number>();
  for (const line of ranks.bpe_ranks.split("\n").filter(Boolean)) {
    const [, offset, ...tokens] = line.split(" ");
    const base = Number(offset);
    if (!Number.isSafeInteger(base)) throw new Error("invalid_tokenizer_assets");
    tokens.forEach((token, index) => vocabulary.set(Buffer.from(token, "base64").toString("latin1"), base + index));
  }
  for (let byte = 0; byte < 256; byte++)
    if (!vocabulary.has(String.fromCharCode(byte))) throw new Error("incomplete_tokenizer_assets");
  const before = (a: Pair, b: Pair) => a.rank < b.rank || a.rank === b.rank && a.left < b.left;
  function countPiece(piece: Buffer): number {
    if (vocabulary.has(piece.toString("latin1"))) return 1;
    const n = piece.length, end = Int32Array.from({ length: n }, (_, i) => i + 1);
    const next = Int32Array.from({ length: n }, (_, i) => i + 1 < n ? i + 1 : -1);
    const previous = Int32Array.from({ length: n }, (_, i) => i - 1), version = new Uint32Array(n);
    const heap: Pair[] = [];
    function offer(left: number): void {
      if (left < 0 || next[left] === -1) return;
      const right = next[left]!, rank = vocabulary.get(piece.subarray(left, end[right]).toString("latin1"));
      if (rank === undefined) return;
      const pair = { rank, left, right, version: version[left]! };
      let i = heap.length; heap.push(pair);
      while (i > 0) { const parent = (i - 1) >>> 1; if (!before(pair, heap[parent]!)) break; heap[i] = heap[parent]!; i = parent; }
      heap[i] = pair;
    }
    function take(): Pair {
      const first = heap[0]!, tail = heap.pop()!;
      if (heap.length) {
        let at = 0;
        while (at * 2 + 1 < heap.length) {
          let child = at * 2 + 1;
          if (child + 1 < heap.length && before(heap[child + 1]!, heap[child]!)) child++;
          if (!before(heap[child]!, tail)) break;
          heap[at] = heap[child]!; at = child;
        }
        heap[at] = tail;
      }
      return first;
    }
    for (let i = 0; i < n - 1; i++) offer(i);
    let count = n;
    while (heap.length) {
      const pair = take(), { left, right } = pair;
      if (end[left] === -1 || end[right] === -1 || next[left] !== right || version[left] !== pair.version) continue;
      end[left] = end[right]!; next[left] = next[right]!; version[left]++;
      if (next[left] !== -1) previous[next[left]!] = left;
      end[right] = -1; count--;
      // A pair's right-hand content can change without its adjacency changing.
      // Invalidate its previous heap entry before offering the new boundary.
      const prior = previous[left]!;
      if (prior !== -1) version[prior]!++;
      offer(prior); offer(left);
    }
    return count;
  }
  return (text: string): number => {
    let count = 0, covered = 0;
    for (const match of text.matchAll(new RegExp(pattern, "ug"))) {
      if (match.index !== covered || !match[0].length) throw new Error("tokenizer_pattern_gap");
      count += countPiece(Buffer.from(match[0], "utf8")); covered += match[0].length;
    }
    if (covered !== text.length) throw new Error("tokenizer_pattern_gap");
    return count;
  };
}
