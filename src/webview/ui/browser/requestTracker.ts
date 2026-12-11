/**
 * Counts host requests in flight and tags each with a generation. `reset()` starts a new generation, so a response
 * that was already on its way when the tree was replaced is recognised and ignored instead of corrupting the count.
 */
export interface RequestTracker {
  /** Note a request going out; returns the generation to send with it. */
  start(): number;
  /** Note a response. Returns false (and changes nothing) when it belongs to an older generation. */
  settle(generation: number | undefined): boolean;
  reset(): void;
  inFlight(): number;
}

export function createRequestTracker(): RequestTracker {
  let generation = 0;
  let pending = 0;
  return {
    start: () => {
      pending += 1;
      return generation;
    },
    settle: (responseGeneration) => {
      if (responseGeneration !== generation) return false;
      pending = Math.max(0, pending - 1);
      return true;
    },
    reset: () => {
      generation += 1;
      pending = 0;
    },
    inFlight: () => pending,
  };
}
