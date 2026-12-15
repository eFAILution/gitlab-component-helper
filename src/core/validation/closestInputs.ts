/**
 * Rank a component's declared inputs by how close they are to a name the user typed, so typo fixes offer the likely
 * input first instead of the first declared ones.
 */

/** A match counts as close when its distance is at most a third of the typed name's length (and at least 1). */
const CLOSE_MATCH_LENGTH_DIVISOR = 3;

/** Case-insensitive Levenshtein distance between two names. */
export function editDistance(first: string, second: string): number {
  const a = first.toLowerCase();
  const b = second.toLowerCase();
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previousRow = Array.from({ length: b.length + 1 }, (_, column) => column);
  for (let row = 1; row <= a.length; row++) {
    const currentRow = [row];
    for (let column = 1; column <= b.length; column++) {
      const substitutionCost = a[row - 1] === b[column - 1] ? 0 : 1;
      currentRow.push(Math.min(
        previousRow[column - 1] + substitutionCost,
        previousRow[column] + 1,
        currentRow[column - 1] + 1,
      ));
    }
    previousRow = currentRow;
  }
  return previousRow[b.length];
}

/** The candidates ordered closest first. Equally close candidates keep their declared order. */
export function rankInputs(typed: string, candidates: readonly string[]): string[] {
  return candidates
    .map((name, declaredIndex) => ({ name, declaredIndex, distance: editDistance(typed, name) }))
    .sort((a, b) => a.distance - b.distance || a.declaredIndex - b.declaredIndex)
    .map(({ name }) => name);
}

/**
 * The one candidate that is clearly the intended input, or `undefined`. Clear means: within the closeness
 * threshold (distance <= max(1, floor(typed length / 3))) and strictly closer than every other candidate, so a tie
 * never picks arbitrarily.
 */
export function closestInput(typed: string, candidates: readonly string[]): string | undefined {
  const [best, runnerUp] = rankInputs(typed, candidates);
  if (best === undefined) return undefined;

  const threshold = Math.max(1, Math.floor(typed.length / CLOSE_MATCH_LENGTH_DIVISOR));
  const bestDistance = editDistance(typed, best);
  if (bestDistance > threshold) return undefined;
  if (runnerUp !== undefined && editDistance(typed, runnerUp) === bestDistance) return undefined;
  return best;
}
