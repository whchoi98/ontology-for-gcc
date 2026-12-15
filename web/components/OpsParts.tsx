'use client';

// What the ops pages share: one GET with a manual reload, the toolbar above a
// view, the wording of a read that failed and the state badge.

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

import type { ProbeError } from '@/lib/api-client';
import { REASON } from '@/lib/probe-reason';
import { useLatestRequest } from '@/lib/use-latest-request';

export { REASON };

/** One GET with a manual reload. A slower, older response never overwrites a
 *  newer one, and nothing is set after unmount (useLatestRequest). `fetcher`
 *  must be stable (a module-level function), or every render reloads. */
export function useLoad<T>(fetcher: () => Promise<T>, what: string) {
  const begin = useLatestRequest();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState('');

  const reload = useCallback(async () => {
    const isLatest = begin();
    setLoading(true);
    setError(null);
    try {
      const res = await fetcher();
      if (!isLatest()) return;
      setData(res);
      setLoadedAt(clock(new Date()));
    } catch (e) {
      if (!isLatest()) return;
      setError(failText(what, e));
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [begin, fetcher, what]);

  useEffect(() => { void reload(); }, [reload]);

  return { data, error, loading, loadedAt, reload };
}

/** One sentence for a failed request. api-client puts the HTTP status in the
 *  message it throws; a network failure carries none. */
export function failText(what: string, e: unknown): string {
  const status = e instanceof Error ? /\((\d{3})\)/.exec(e.message)?.[1] : undefined;
  return `${what} 불러오지 못했습니다${status ? ` (HTTP ${status})` : ''}`;
}

export function Lead({ children }: { children: React.ReactNode }) {
  return <p className="max-w-3xl text-sm leading-6 text-ink-400">{children}</p>;
}

export function LoadingLine({ text }: { text: string }) {
  return (
    <p className="mt-4 flex items-center gap-2 text-xs text-ink-400" role="status">
      <span className="live-dot" />
      {text}
    </p>
  );
}

export function Toolbar({
  loading, loadedAt, onReload, children,
}: {
  loading: boolean;
  loadedAt: string;
  onReload: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-secondary btn-sm" onClick={onReload} disabled={loading}>
        <RefreshCw strokeWidth={1.5} />
        새로고침
      </button>
      {children}
      {/* A reload keeps the last result on screen, so it says it is running here. */}
      {loading && loadedAt ? (
        <span className="ml-auto flex items-center gap-2 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          다시 불러오는 중
        </span>
      ) : (
        loadedAt && <span className="ml-auto font-mono text-2xs text-ink-500">조회 {loadedAt}</span>
      )}
    </div>
  );
}

/** A section of an ops page: a quiet label over its content. */
export function Section({
  title, note, children,
}: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="label">{title}</h2>
      {note && <p className="mt-1 max-w-3xl text-xs leading-5 text-ink-500">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

export type Tone = 'ok' | 'warn' | 'bad';
const BADGE: Record<Tone, string> = { ok: 'badge badge-ok', warn: 'badge badge-warn', bad: 'badge badge-bad' };

/** The tone of an AWS state name: the steady state is ok, a failed one bad,
 *  anything in between (creating, modifying, a rollout in progress) a warning. */
export function toneOf(state: string, steady: readonly string[]): Tone {
  if (steady.includes(state)) return 'ok';
  return /fail|inaccessible|incompatible|inactive/i.test(state) ? 'bad' : 'warn';
}

export function StateBadge({ state, steady }: { state?: string | null; steady: readonly string[] }) {
  if (!state) return <span className="text-ink-500">—</span>;
  return <span className={BADGE[toneOf(state, steady)]}>{state}</span>;
}

/** A group the API could not read: the reason, in place of its figures. */
export function ReasonNotice({ reason, className }: { reason: ProbeError; className?: string }) {
  return (
    <p role="status" className={className ? `notice notice-warn ${className}` : 'notice notice-warn'}>
      {REASON[reason].detail}
    </p>
  );
}

export function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** A number for display; — when the API sent none. Never a zero in its place. */
export function num(v: unknown): string {
  return isNum(v) ? v.toLocaleString('ko-KR') : '—';
}

/** HH:MM:SS, local time. Written out so every browser shows the same form. */
export function clock(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** An ISO time from the API (UTC) in the viewer's time zone: `YYYY-MM-DD HH:MM:SS`. */
export function fmtLocal(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${clock(d)}`;
}
