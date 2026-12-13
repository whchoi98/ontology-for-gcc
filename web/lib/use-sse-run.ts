"use client";

// One run of a scenario stream: start, progress, stop, error.
//
// Every scenario page posts a form to an SSE endpoint and folds the events
// into its own result. What they share is here: the phases that have passed,
// whether a run is in flight, how it ended, the stop button, and the rule
// that only the newest run may update the page.
//
//   const run = useSseRun();
//   function go() {
//     setRows([]); setSummary('');
//     void run.start<Data>('/payment/stream', body, (ev) => {
//       if (ev.type === 'delta' && typeof ev.data.text === 'string') setSummary((s) => s + ev.data.text);
//       else if (ev.type === 'result') setRows(ev.data.matrix ?? []);
//     });
//   }
//   <RunButton running={run.running} onRun={go} onStop={run.stop} label="분석" />
//   <PipelineChips phases={run.phases} loading={run.running} />
//   {run.error && <p className="notice notice-bad">{run.error}</p>}

import { useCallback, useEffect, useRef, useState } from "react";
import { streamSSE } from "./api-client";
import { phaseChip, type PhaseChip } from "./phases";

export interface SseEvent<T> {
  type: string;
  data: T;
}

interface RunState {
  running: boolean;
  phases: PhaseChip[];
  /** Why the last run failed, in words for the user. `null` while it runs,
   *  after a clean end and after a stop. */
  error: string | null;
  /** The last run was stopped with `stop()`. What arrived before is kept. */
  stopped: boolean;
  /** A run has started since the page opened (or since `reset()`). */
  started: boolean;
}

const IDLE: RunState = { running: false, phases: [], error: null, stopped: false, started: false };

export interface SseRun extends RunState {
  /** Starts a run and cancels the one in flight, if any. `onEvent` receives
   *  the events of this run only — never a late event of a cancelled one.
   *  Resolves when the run has ended (also after a stop or a failure). */
  start: <T = Record<string, unknown>>(
    path: string,
    body: unknown,
    onEvent: (ev: SseEvent<T>) => void,
  ) => Promise<void>;
  /** Cancels the run in flight. The page keeps what has arrived. */
  stop: () => void;
  /** Cancels and clears phases, error and `started`. */
  reset: () => void;
}

/** `phaseLabels` names phases for this page's stream where the shared
 *  wording of lib/phases.ts does not fit (pass a module-level constant). */
export function useSseRun(phaseLabels?: Readonly<Record<string, string>>): SseRun {
  const [state, setState] = useState<RunState>(IDLE);
  // Read through a ref so `start` keeps its identity.
  const labels = useRef(phaseLabels);
  labels.current = phaseLabels;
  // The controller of the run that may still update the page. A newer run,
  // `reset()` and unmount replace or clear it, which retires the older run.
  const current = useRef<AbortController | null>(null);

  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);

  const start = useCallback(async <T,>(
    path: string,
    body: unknown,
    onEvent: (ev: SseEvent<T>) => void,
  ) => {
    current.current?.abort();
    const ctrl = new AbortController();
    current.current = ctrl;
    const mine = () => current.current === ctrl;

    setState({ running: true, phases: [], error: null, stopped: false, started: true });
    let error: string | null = null;
    let stopped = false;

    for await (const ev of streamSSE<T>(path, body, ctrl.signal)) {
      if (!mine()) return;
      const data = (ev.data ?? {}) as Record<string, unknown>;
      if (ev.type === "phase") {
        const chip = phaseChip(data, labels.current);
        if (chip) setState((s) => ({ ...s, phases: [...s.phases, chip] }));
      } else if (ev.type === "final" && data.ok === false) {
        if (data.aborted === true) stopped = true;
        else error = typeof data.error === "string" && data.error ? data.error : "요청을 처리하지 못했습니다";
      }
      onEvent(ev);
    }

    if (!mine()) return;
    current.current = null;
    setState((s) => ({ ...s, running: false, error, stopped }));
  }, []);

  const stop = useCallback(() => {
    current.current?.abort();
  }, []);

  const reset = useCallback(() => {
    current.current?.abort();
    current.current = null;
    setState(IDLE);
  }, []);

  return { ...state, start, stop, reset };
}
