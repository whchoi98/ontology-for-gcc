// The weather × fuel rows of POST /weather/stream as a table: one line per
// 시도, or one line per date when the rows cover a single 시도.
//
// The API joins every weather row to the transactions of its 시도 and date.
// Weather rows are hourly, so a day's transaction count and revenue repeat on
// each of that day's rows. They are counted once per date here; rain is added
// up over the hours and temperature is averaged over them.

import { SIDO } from '@/lib/standards';

export type WeatherRow = {
  sido?: string | null;
  /** `YYYYMMDD`. */
  dt?: string | null;
  temp?: number | null;
  rain?: number | null;
  tx_count?: number | null;
  rev?: number | null;
};

interface Tally {
  tempSum: number;
  tempN: number;
  rainSum: number;
  rainN: number;
  tx: number;
  rev: number;
}

interface Line extends Tally {
  key: string;
  days: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const empty = (): Tally => ({ tempSum: 0, tempN: 0, rainSum: 0, rainN: 0, tx: 0, rev: 0 });

/** One tally per 시도 and date. */
function byDay(rows: WeatherRow[]): Map<string, Map<string, Tally>> {
  const out = new Map<string, Map<string, Tally>>();
  for (const r of rows) {
    const sido = r.sido ?? '';
    const dt = r.dt ?? '';
    const days = out.get(sido) ?? new Map<string, Tally>();
    out.set(sido, days);
    let day = days.get(dt);
    if (!day) {
      // The first row of a day carries that day's transactions.
      day = { ...empty(), tx: isNum(r.tx_count) ? r.tx_count : 0, rev: isNum(r.rev) ? r.rev : 0 };
      days.set(dt, day);
    }
    if (isNum(r.temp)) { day.tempSum += r.temp; day.tempN += 1; }
    if (isNum(r.rain)) { day.rainSum += r.rain; day.rainN += 1; }
  }
  return out;
}

function total(key: string, days: Iterable<Tally>): Line {
  const line: Line = { key, days: 0, ...empty() };
  for (const d of days) {
    line.days += 1;
    line.tempSum += d.tempSum;
    line.tempN += d.tempN;
    line.rainSum += d.rainSum;
    line.rainN += d.rainN;
    line.tx += d.tx;
    line.rev += d.rev;
  }
  return line;
}

/** Standard 시도 order; a name outside the standard goes last. */
const rank = (sido: string) => {
  const i = SIDO.indexOf(sido);
  return i < 0 ? SIDO.length : i;
};

const int = (v: number) => Math.round(v).toLocaleString('ko-KR');
const date = (dt: string) => (/^\d{8}$/.test(dt) ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6)}` : dt || '—');

export default function WeatherOverlay({ rows }: { rows: WeatherRow[] }) {
  if (rows.length === 0) {
    return <p className="p-4 text-sm text-ink-500">날씨 데이터와 결합한 행이 없습니다</p>;
  }

  const sidos = byDay(rows);
  const perDate = sidos.size === 1;
  const lines: Line[] = perDate
    ? [...[...sidos.values()][0].entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([dt, day]) => total(dt, [day]))
    : [...sidos.entries()]
        .sort((a, b) => rank(a[0]) - rank(b[0]))
        .map(([sido, days]) => total(sido, days.values()));

  return (
    <table className="table-plain">
      <thead>
        <tr>
          <th>{perDate ? '날짜' : '시도'}</th>
          {!perDate && <th className="text-right">일수</th>}
          <th className="text-right">평균 기온 (°C)</th>
          <th className="text-right">강수량 (mm)</th>
          <th className="text-right">거래 수</th>
          <th className="text-right">매출 (원)</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.key}>
            {perDate
              ? <td className="font-mono text-xs">{date(l.key)}</td>
              : <td>{l.key || '—'}</td>}
            {!perDate && <td className="text-right font-mono text-xs">{int(l.days)}</td>}
            <td className="text-right font-mono text-xs">{l.tempN > 0 ? (l.tempSum / l.tempN).toFixed(1) : '—'}</td>
            <td className="text-right font-mono text-xs">{l.rainN > 0 ? l.rainSum.toFixed(1) : '—'}</td>
            <td className="text-right font-mono text-xs">{int(l.tx)}</td>
            <td className="text-right font-mono text-xs">{int(l.rev)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
