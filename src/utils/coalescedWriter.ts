import { Logger } from './logger';

/** A write that can be requested often and runs rarely. */
export interface CoalescedWriter {
  /** Ask for a write. Calls inside the delay share the one write that fires when the delay ends. */
  schedule(): void;
  /** Run a pending write now, and wait for one already running. Resolves at once when neither exists. */
  flush(): Promise<void>;
  /** Drop a pending write without running it. */
  cancel(): void;
}

/**
 * Coalesce bursts of write requests into one write per `delayMs`.
 *
 * The delay starts at the first request, so a steady stream still writes every `delayMs` instead of waiting for quiet.
 *
 * @param write   The write to run. It reads current state when it runs, so it always sees the latest data.
 * @param delayMs How long to wait after the first request before writing.
 */
export function createCoalescedWriter(write: () => Promise<void>, delayMs: number): CoalescedWriter {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;

  const run = (): Promise<void> => {
    timer = undefined;
    const current = write().finally(() => {
      if (inFlight === current) inFlight = undefined;
    });
    inFlight = current;
    return current;
  };

  const runFromTimer = (): void => {
    run().catch((error: unknown) => {
      Logger.getInstance().error(`[CoalescedWriter] Scheduled write failed: ${error}`, 'CoalescedWriter');
    });
  };

  return {
    schedule: () => {
      if (timer !== undefined) return;
      timer = setTimeout(runFromTimer, delayMs);
    },
    flush: async () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        await run();
        return;
      }
      await inFlight;
    },
    cancel: () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
