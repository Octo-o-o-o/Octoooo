/** Offline evaluation helpers. No model, source reader, network or product authority. */
export type RelevanceGrade = 0 | 1 | 2;
export type LocalLabel = { state: "judged"; grade: RelevanceGrade; quotes: string[]; rationale: string }
  | { state: "unjudged"; reason: string };

export function validateLocalLabel(source: string, raw: unknown): LocalLabel {
  if (!raw || typeof raw !== "object") return { state: "unjudged", reason: "invalid_shape" };
  const value = raw as Record<string, unknown>;
  if (![0, 1, 2].includes(value.grade as number) || value.certainty !== "sure")
    return { state: "unjudged", reason: "uncertain_or_invalid_grade" };
  if (typeof value.rationale !== "string" || !value.rationale.trim() || value.rationale.length > 600 ||
    !Array.isArray(value.quotes) || value.quotes.length < 1 || value.quotes.length > 3 ||
    value.quotes.some(quote => typeof quote !== "string" || quote.length < 6 || quote.length > 300 || !source.includes(quote)))
    return { state: "unjudged", reason: "invalid_or_unverified_evidence" };
  return { state: "judged", grade: value.grade as RelevanceGrade, quotes: value.quotes as string[], rationale: value.rationale };
}

/** Two passes of one local model establish self-agreement, not independent truth. */
export function agreeLocalLabels(first: LocalLabel, second: LocalLabel): LocalLabel {
  if (first.state !== "judged" || second.state !== "judged") return { state: "unjudged", reason: "incomplete_passes" };
  if (first.grade !== second.grade) return { state: "unjudged", reason: "model_self_disagreement" };
  return first;
}

export function scoreJudgedPool(pool: ReadonlyMap<string, RelevanceGrade | null>, ranked: readonly string[], selected: readonly string[]) {
  if (ranked.length > 5 || new Set(ranked).size !== ranked.length || new Set(selected).size !== selected.length ||
    ranked.some(id => !pool.has(id)) || selected.some(id => !ranked.includes(id))) throw new Error("invalid_evaluation_ranking");
  const known = [...pool.values()].filter((grade): grade is RelevanceGrade => grade !== null);
  if (known.some(grade => ![0, 1, 2].includes(grade))) throw new Error("invalid_evaluation_grade");
  const relevant = [...pool].filter(([, grade]) => grade !== null && grade > 0).map(([id]) => id);
  const judgedRanking = ranked.filter(id => pool.get(id) !== null);
  const dcg = (grades: RelevanceGrade[]) => grades.slice(0, 5).reduce<number>((sum, grade, i) => sum + (2 ** grade - 1) / Math.log2(i + 2), 0);
  const ideal = dcg([...known].sort((a, b) => b - a));
  const unknown = [...pool].filter(([, grade]) => grade === null).length;
  // Enumerate only unknown ranks (at most five). For each assignment, unranked
  // unknowns can only change IDCG: all 2 maximizes it, all 0 minimizes it.
  // These exact extrema preserve unknowns without enumerating the whole corpus.
  const unknownIds = [...pool].filter(([, grade]) => grade === null).map(([id]) => id);
  const ndcgBounds: [number, number] = [1, 0], budgetRecallBounds: [number, number] = [1, 0];
  const possibleAnswerAssignments = unknown <= 10 ? 3 ** unknown - (relevant.length ? 0 : 1) : -1;
  if (relevant.length || unknown) {
    const rankedUnknown = ranked.filter(id => pool.get(id) === null);
    const outsideUnknown = unknown - rankedUnknown.length;
    const values = new Map(pool), bestKnown = [...known].sort((a, b) => b - a).slice(0, 5);
    const visit = (at: number): void => {
      if (at < rankedUnknown.length) {
        for (const grade of [0, 1, 2] as const) { values.set(rankedUnknown[at]!, grade); visit(at + 1); }
        return;
      }
      const inside = rankedUnknown.map(id => values.get(id) as RelevanceGrade);
      const minIdeal = dcg([...bestKnown, ...inside].sort((a, b) => b - a));
      const maxIdeal = dcg([...bestKnown, ...inside, ...Array<RelevanceGrade>(Math.min(5, outsideUnknown)).fill(2)].sort((a, b) => b - a));
      if (!maxIdeal) return;
      const numerator = dcg(ranked.map(id => values.get(id) as RelevanceGrade));
      ndcgBounds[0] = Math.min(ndcgBounds[0], numerator / maxIdeal);
      ndcgBounds[1] = Math.max(ndcgBounds[1], minIdeal ? numerator / minIdeal : 0);
    };
    visit(0);
    const selectedUnknown = selected.filter(id => pool.get(id) === null).length;
    const selectedKnownPositive = selected.filter(id => relevant.includes(id)).length;
    const minDenominator = relevant.length + unknownIds.length - selectedUnknown;
    const maxDenominator = relevant.length + selectedUnknown;
    budgetRecallBounds[0] = minDenominator ? selectedKnownPositive / minDenominator : 1;
    budgetRecallBounds[1] = maxDenominator ? (selectedKnownPositive + selectedUnknown) / maxDenominator : 0;
  }
  return {
    poolSize: pool.size, judged: known.length, unknown, rankingJudged: judgedRanking.length,
    // Condensed diagnostic only: unknown documents are removed, never labeled 0.
    judgedPoolNdcg5: ideal ? dcg(judgedRanking.map(id => pool.get(id) as RelevanceGrade)) / ideal : null,
    // Primary is unavailable until the entire small source pool is judged.
    completePoolNdcg5: unknown || !ideal ? null : dcg(ranked.map(id => pool.get(id) as RelevanceGrade)) / ideal,
    pooledRecall5: relevant.length ? ranked.filter(id => relevant.includes(id)).length / relevant.length : null,
    budgetPooledRecall: relevant.length ? selected.filter(id => relevant.includes(id)).length / relevant.length : null,
    noKnownAnswer: relevant.length === 0, confirmedNoAnswer: unknown === 0 && relevant.length === 0,
    unknownSelected: selected.filter(id => pool.get(id) === null).length,
    irrelevantSelected: selected.filter(id => pool.get(id) === 0).length,
    ndcgBounds: possibleAnswerAssignments ? ndcgBounds : null,
    budgetRecallBounds: possibleAnswerAssignments ? budgetRecallBounds : null,
    possibleAnswerAssignments,
  };
}
