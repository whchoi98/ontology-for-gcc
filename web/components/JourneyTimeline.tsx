'use client';

// One customer's events on a single vertical line, oldest first: app events,
// fuel transactions, term agreements and coupon uses, as POST /journey/stream
// returns them. The kind of an event is told by its icon, not by colour. The
// one accent is a fuel transaction whose grade differs from the transaction
// before it — the change this page exists to show.

import { memo, useEffect, useMemo, useState } from 'react';
import { Circle, FileCheck, Fuel, Smartphone, Ticket, type LucideIcon } from 'lucide-react';
import { fuelGradeLabel } from '@/lib/standards';

export type JourneyEvent = {
  /** `app` | `transaction` | `term` | `coupon`. */
  source?: string | null;
  ts?: string | null;
  /** App action, fuel grade, term name or coupon number, by source. */
  event?: string | null;
  /** App label, amount, approval flag or used amount, by source. */
  detail?: string | null;
};

export type FuelTransition = { ts?: string | null; from?: string | null; to?: string | null };

const KINDS: readonly { source: string; label: string; icon: LucideIcon }[] = [
  { source: 'transaction', label: '주유', icon: Fuel },
  { source: 'app',         label: '앱',   icon: Smartphone },
  { source: 'term',        label: '약관', icon: FileCheck },
  { source: 'coupon',      label: '쿠폰', icon: Ticket },
];
const OTHER_KIND = { source: '', label: '기타', icon: Circle };
const kindOf = (source: string | null | undefined) =>
  KINDS.find((k) => k.source === source) ?? OTHER_KIND;

/** Rows drawn at first, and added by each 「더 보기」. */
const PAGE = 200;

interface Stamp { date: string; time: string | null }

/** The sources stamp time differently: `2026-03-14T18:00:00+09:00` (app,
 *  transaction) and `20260314` (term, coupon). Both read `2026-03-14`. A
 *  missing or all-zero date is `null`; midnight is taken as "no time". */
function stamp(ts: string | null | undefined): Stamp | null {
  if (!ts) return null;
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ]?(\d{2}):?(\d{2}))?/.exec(ts);
  if (!m || m[1] === '0000') return null;
  const time = m[4] !== undefined && `${m[4]}${m[5]}` !== '0000' ? `${m[4]}:${m[5]}` : null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time };
}

/** Korean name of a fuel grade. Real transactions carry `unknown` where the
 *  source has no grade. */
export function gradeName(grade: string | null | undefined): string {
  return grade === 'unknown' ? '유종 미상' : fuelGradeLabel(grade);
}

/** A value that is an identifier (term code, coupon number), not a name. */
const isCode = (s: string) => /^[A-Za-z0-9._+-]+$/.test(s);

const won = (s: string | null | undefined) => {
  const n = s === null || s === undefined || s === '' ? NaN : Number(s);
  return Number.isFinite(n) ? `${Math.round(n).toLocaleString('ko-KR')}원` : null;
};

interface Row {
  key: number;
  event: JourneyEvent;
  stamp: Stamp | null;
  /** Set on the fuel transaction that changed grade. */
  changedFrom: string | null;
}

function JourneyTimeline({
  events,
  transitions,
}: {
  events: JourneyEvent[];
  transitions: FuelTransition[];
}) {
  const [only, setOnly] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  useEffect(() => { setShown(PAGE); }, [events, only]);

  const rows = useMemo(() => {
    // A transition names its transaction by time and new grade. Each one
    // marks a single row, the first that fits.
    const pending = new Map<string, string[]>();
    for (const t of transitions) {
      const key = `${t.ts ?? ''}|${t.to ?? ''}`;
      pending.set(key, [...(pending.get(key) ?? []), t.from ?? '']);
    }
    const out: Row[] = events.map((event, key) => {
      let changedFrom: string | null = null;
      if (event.source === 'transaction') {
        const queue = pending.get(`${event.ts ?? ''}|${event.event ?? ''}`);
        if (queue && queue.length > 0) changedFrom = queue.shift() ?? null;
      }
      return { key, event, stamp: stamp(event.ts), changedFrom };
    });
    // The API orders by the raw string, which puts every `2025-…` before
    // every `2025MMDD` of the same year. Order by the date read from both
    // forms; undated events go last. Ties keep the API's order.
    const order = (r: Row) => (r.stamp ? `${r.stamp.date} ${r.stamp.time ?? ''}` : '9999');
    return out.sort((a, b) => order(a).localeCompare(order(b)) || a.key - b.key);
  }, [events, transitions]);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of rows) {
      const source = kindOf(r.event.source).source;
      c.set(source, (c.get(source) ?? 0) + 1);
    }
    return c;
  }, [rows]);

  if (rows.length === 0) {
    return <p className="text-sm text-ink-500">이 고객의 이벤트가 없습니다</p>;
  }

  const kinds = [...KINDS, OTHER_KIND].filter((k) => (counts.get(k.source) ?? 0) > 0);
  const visible = only === null ? rows : rows.filter((r) => kindOf(r.event.source).source === only);
  const page = visible.slice(0, shown);

  return (
    <div>
      {/* The legend of the icons doubles as a filter. */}
      <div className="flex flex-wrap gap-1" role="group" aria-label="이벤트 종류">
        <button
          type="button"
          aria-pressed={only === null}
          onClick={() => setOnly(null)}
          className={`btn btn-ghost btn-sm ${only === null ? 'bg-ink-800 text-ink-100' : ''}`}
        >
          전체
          <span className="font-mono text-ink-500">{rows.length.toLocaleString('ko-KR')}</span>
        </button>
        {kinds.map((k) => (
          <button
            key={k.source}
            type="button"
            aria-pressed={only === k.source}
            onClick={() => setOnly(only === k.source ? null : k.source)}
            className={`btn btn-ghost btn-sm ${only === k.source ? 'bg-ink-800 text-ink-100' : ''}`}
          >
            <k.icon strokeWidth={1.5} />
            {k.label}
            <span className="font-mono text-ink-500">{(counts.get(k.source) ?? 0).toLocaleString('ko-KR')}</span>
          </button>
        ))}
      </div>

      <ol className="mt-3 max-h-[40rem] overflow-y-auto pr-2">
        {page.map((row, i) => {
          const { event } = row;
          const kind = kindOf(event.source);
          const changed = row.changedFrom !== null;
          const date = row.stamp?.date ?? '날짜 없음';
          const sameDate = i > 0 && (page[i - 1].stamp?.date ?? '날짜 없음') === date;
          const last = i === page.length - 1;
          return (
            <li key={row.key} className="grid grid-cols-[7.5rem_1.25rem_minmax(0,1fr)] gap-x-3">
              {/* The date is printed once per day; the rows under it carry
                  only a time, if the source has one. */}
              <div className="pt-0.5 text-right font-mono text-xs leading-5">
                {!sameDate && <span className="text-ink-400">{date}</span>}
                {row.stamp?.time && <span className="ml-2 text-ink-500">{row.stamp.time}</span>}
              </div>

              <div className="relative flex justify-center">
                {!last && <span className="absolute bottom-0 left-1/2 top-0 border-l border-ink-700" aria-hidden />}
                <span className="relative flex h-6 w-5 items-center justify-center bg-ink-900">
                  <kind.icon
                    className={`h-4 w-4 ${changed ? 'text-accent-300' : 'text-ink-400'}`}
                    strokeWidth={1.5}
                    aria-hidden
                  />
                </span>
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-3 pt-0.5 text-sm leading-5">
                <span className="w-8 shrink-0 text-xs text-ink-500">{kind.label}</span>
                {event.source === 'transaction' ? (
                  <>
                    <span className={changed ? 'text-accent-300' : 'text-ink-100'}>
                      {gradeName(event.event)}
                    </span>
                    {won(event.detail) && <span className="font-mono text-xs text-ink-400">{won(event.detail)}</span>}
                    {changed && (
                      <>
                        <span className="badge">유종 전환</span>
                        <span className="text-xs text-ink-400">
                          직전 거래는 {gradeName(row.changedFrom)}
                        </span>
                      </>
                    )}
                  </>
                ) : event.source === 'term' ? (
                  <>
                    {event.event && isCode(event.event)
                      ? <span className="id-tag">{event.event}</span>
                      : <span className="text-ink-100">{event.event ?? '—'}</span>}
                    <span className="text-xs text-ink-400">
                      {event.detail === 'Y' ? '동의' : event.detail === 'N' ? '미동의' : event.detail ?? ''}
                    </span>
                  </>
                ) : event.source === 'coupon' ? (
                  <>
                    {event.event
                      ? <span className="id-tag">{event.event}</span>
                      : <span className="text-ink-100">—</span>}
                    {won(event.detail) && (
                      <span className="font-mono text-xs text-ink-400">{won(event.detail)} 사용</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="min-w-0 break-words text-ink-100">{event.event ?? '—'}</span>
                    {event.detail && <span className="min-w-0 break-words text-xs text-ink-400">{event.detail}</span>}
                  </>
                )}
              </div>
            </li>
          );
        })}
        {visible.length > page.length && (
          <li className="grid grid-cols-[7.5rem_1.25rem_minmax(0,1fr)] gap-x-3 pb-1">
            <span className="col-start-3">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShown((n) => n + PAGE)}>
                다음 {Math.min(PAGE, visible.length - page.length).toLocaleString('ko-KR')}건 더 보기
              </button>
            </span>
          </li>
        )}
      </ol>
    </div>
  );
}

// A long journey is thousands of rows; skip the re-render when the page
// re-renders around it with the same events.
export default memo(JourneyTimeline);
