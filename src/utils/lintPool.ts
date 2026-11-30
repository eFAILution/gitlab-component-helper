/**
 * Runs one task per item with bounded concurrency, stopping early when cancelled. Pure: the caller supplies the task,
 * so tests can drive it without spawning processes.
 */

export interface LintPoolOptions {
  /** Most tasks running at once. */
  concurrency: number;
  /** Aborting it stops new tasks starting and is passed to running ones so they can stop too. */
  signal: AbortSignal;
  /** Errors that end the whole run, such as a missing binary; anything else only loses that item's result. */
  isFatal: (error: unknown) => boolean;
  /** Told about each non-fatal error. */
  onError: (error: unknown) => void;
}

/**
 * @param items - Work items, such as lint units.
 * @param task - Runs one item; receives a signal that aborts on cancellation or a fatal error.
 * @param options - Concurrency, cancellation and error handling.
 * @returns Each completed item's result, in item order.
 * @throws The first fatal error, or the signal's reason when cancelled.
 */
export async function runLintPool<T, R>(
  items: readonly T[],
  task: (item: T, signal: AbortSignal) => Promise<R>,
  options: LintPoolOptions,
): Promise<R[]> {
  const controller = new AbortController();
  const forwardAbort = (): void => controller.abort(options.signal.reason);
  if (options.signal.aborted) forwardAbort();
  else options.signal.addEventListener('abort', forwardAbort, { once: true });

  const results: (R | undefined)[] = [];
  let fatal: { error: unknown } | undefined;
  let next = 0;

  /** Takes the next item until none are left or the run is stopped; several run side by side. */
  const worker = async (): Promise<void> => {
    while (next < items.length && !controller.signal.aborted) {
      const index = next++;
      try {
        results[index] = await task(items[index], controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (options.isFatal(error)) {
          fatal = { error };
          controller.abort(error);
          return;
        }
        options.onError(error);
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(options.concurrency, items.length) }, worker));
  } finally {
    options.signal.removeEventListener('abort', forwardAbort);
  }
  if (fatal) throw fatal.error;
  if (options.signal.aborted) throw options.signal.reason;
  return results.filter((result): result is R => result !== undefined);
}
