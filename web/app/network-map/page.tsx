'use client';

// H — 권역 경쟁 지도. Counts GasStation by 시도 × brand (POST
// /network-map/stream), draws the 시도 totals as a choropleth, sets GS칼텍스
// against the other brands, and ends with the summary written for the active
// department. The station chat beside the map is its own component.

import { useEffect, useMemo, useState } from 'react';
import { RotateCw } from 'lucide-react';
import KoreaChoropleth from '@/components/KoreaChoropleth';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { StationChatPanel } from '@/components/StationChatPanel';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { BRANDS, SIDO, brandLabel } from '@/lib/standards';
import { useSseRun } from '@/lib/use-sse-run';

type Row = {
  sido?: string | null;
  brand?: string | null;
  stations?: number | null;
  avg_price?: number | null;
};

type StreamData = { text?: string; stations_by_sido?: Row[]; summary?: string };

/** GS칼텍스 in `GasStation.brand_cd`. */
const OWN_BRAND = 'GSC';
const STANDARD_SIDO: ReadonlySet<string> = new Set(SIDO);
const BRAND_ORDER: ReadonlyMap<string, number> = new Map(BRANDS.map((b, i) => [b.value, i]));

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

const share = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—';

interface SidoCounts {
  sido: string;
  total: number;
  byBrand: Map<string, number>;
  /** `avg_price` of the (시도, brand) rows that carry one. */
  price: Map<string, number>;
}

/** The API's long (시도, brand) rows as a 시도 × brand matrix plus totals. */
function fold(rows: Row[]) {
  const bySido = new Map<string, SidoCounts>();
  const national = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    const n = typeof r.stations === 'number' && Number.isFinite(r.stations) ? r.stations : 0;
    const sido = r.sido ?? '';
    const brand = r.brand ?? '';
    let s = bySido.get(sido);
    if (!s) {
      s = { sido, total: 0, byBrand: new Map(), price: new Map() };
      bySido.set(sido, s);
    }
    s.total += n;
    s.byBrand.set(brand, (s.byBrand.get(brand) ?? 0) + n);
    if (typeof r.avg_price === 'number' && Number.isFinite(r.avg_price)) s.price.set(brand, r.avg_price);
    national.set(brand, (national.get(brand) ?? 0) + n);
    total += n;
  }

  // GS칼텍스 first, then the standard order, then codes the standard lacks.
  const brands = [...national.keys()].sort(
    (a, b) => (BRAND_ORDER.get(a) ?? BRANDS.length) - (BRAND_ORDER.get(b) ?? BRANDS.length) || a.localeCompare(b),
  );
  const sidos = [...bySido.values()].sort((a, b) => b.total - a.total);

  // Only the 17 standard 시도 have a shape on the map.
  const mapData: Record<string, number> = {};
  let offMap = 0;
  for (const s of sidos) {
    if (STANDARD_SIDO.has(s.sido)) mapData[s.sido] = s.total;
    else offMap += s.total;
  }
  return { bySido, national, total, brands, sidos, mapData, offMap };
}

export default function NetworkMapPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState('');
  const [picked, setPicked] = useState<string | null>(null);

  function load() {
    // The counts are the same for every department, so the map keeps what it
    // shows while the summary is rewritten.
    setSummary('');
    void run.start<StreamData>('/network-map/stream', { persona_id: active }, (ev) => {
      if (ev.type === 'delta' && typeof ev.data.text === 'string') {
        const text = ev.data.text;
        setSummary((s) => s + text);
      } else if (ev.type === 'result') {
        if (Array.isArray(ev.data.stations_by_sido)) setRows(ev.data.stations_by_sido);
        if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
      }
    });
  }

  // Runs on open and again when the department changes.
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const view = useMemo(() => fold(rows), [rows]);
  const selected = picked !== null && view.bySido.has(picked) ? picked : null;
  const scope = selected !== null ? view.bySido.get(selected) : undefined;
  const scopeCounts = scope ? scope.byBrand : view.national;
  const scopeTotal = scope ? scope.total : view.total;
  const bars = view.brands
    .map((brand) => ({ brand, n: scopeCounts.get(brand) ?? 0, price: scope?.price.get(brand) }))
    .filter((b) => b.n > 0)
    .sort((a, b) => b.n - a.n);
  const barMax = bars.length > 0 ? bars[0].n : 0;

  const own = view.national.get(OWN_BRAND) ?? 0;
  const lead = [...view.national.entries()].sort((a, b) => b[1] - a[1])[0];
  const onMap = Object.keys(view.mapData).length;
  const done = run.started && !run.running;

  /** A 시도 as the API names it: a standard name, a raw Opinet area code, or nothing. */
  const sidoLabel = (sido: string) =>
    STANDARD_SIDO.has(sido) ? sido
      : sido ? <span className="id-tag">{sido}</span>
        : <span className="text-ink-400">미분류</span>;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="H"
        title="권역 경쟁 지도"
        tech="Neptune GasStation 시도 × 상표 집계 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          주유소를 시도와 상표로 집계해 시도별 주유소 수를 지도에 그리고, GS칼텍스와 다른 상표의 구성을 비교합니다.
          부서를 바꾸면 같은 집계를 그 부서의 KPI 관점으로 다시 요약합니다.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <RunButton
            running={run.running}
            onRun={load}
            onStop={run.stop}
            label="다시 집계"
            icon={<RotateCw strokeWidth={1.5} />}
          />
          <PipelineChips phases={run.phases} loading={run.running} />
        </div>

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && rows.length === 0 && (
          <p className="notice mt-4">집계된 주유소가 없습니다</p>
        )}

        {rows.length > 0 && (
          <div className="mt-6">
            <KpiStrip
              kpis={[
                { label: '주유소', value: int(view.total), delta: `상표 ${view.brands.length}개` },
                {
                  label: '지도에 표시한 시도',
                  value: int(onMap),
                  delta: view.offMap > 0 ? `표준 시도 밖 ${int(view.offMap)}곳` : `표준 시도 ${SIDO.length}개 중`,
                },
                { label: 'GS칼텍스', value: int(own), delta: `전체의 ${share(own, view.total)}` },
                {
                  label: '주유소가 가장 많은 상표',
                  value: lead ? brandLabel(lead[0]) : '—',
                  delta: lead ? `${int(lead[1])}곳` : undefined,
                },
              ]}
            />
          </div>
        )}

        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <section className="card p-4 xl:col-span-2" aria-label="시도별 주유소 수와 상표 구성">
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="text-sm font-medium text-ink-100">시도별 주유소 수</h2>
                  <span className="text-xs text-ink-500">시도를 누르면 그 시도의 상표 구성을 봅니다</span>
                </div>
                <KoreaChoropleth data={view.mapData} unit="곳" selected={selected} onSelect={setPicked} />
                {view.offMap > 0 && (
                  <p className="mt-2 text-xs text-ink-500">
                    시도 이름이 표준과 맞지 않는 주유소 {int(view.offMap)}곳은 지도에 없고 아래 표에 있습니다
                  </p>
                )}
              </div>

              <div>
                <div className="mb-3 flex min-h-8 items-center gap-3">
                  <h2 className="text-sm font-medium text-ink-100">상표 구성</h2>
                  <span className="text-xs text-ink-400">{selected === null ? '전국' : sidoLabel(selected)}</span>
                  {selected !== null && (
                    <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={() => setPicked(null)}>
                      전국 보기
                    </button>
                  )}
                </div>
                {bars.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm text-ink-500">
                    {run.running && <span className="live-dot" />}
                    {run.running ? '집계하고 있습니다' : '집계된 주유소가 없습니다'}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {bars.map((b) => {
                      const isOwn = b.brand === OWN_BRAND;
                      return (
                        <li key={b.brand}>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className={`min-w-0 truncate text-sm ${isOwn ? 'text-accent-300' : 'text-ink-100'}`}>
                              {brandLabel(b.brand)}
                            </span>
                            <span className="shrink-0 font-mono text-xs text-ink-400">
                              <span className="text-ink-100">{int(b.n)}</span> · {share(b.n, scopeTotal)}
                            </span>
                          </div>
                          {/* GS칼텍스 is the accent; every other brand is one neutral. */}
                          <div className="mt-1 h-2 rounded-sm bg-ink-800">
                            <div
                              className={`h-2 rounded-sm ${isOwn ? 'bg-accent-400' : 'bg-ink-500'}`}
                              style={{ width: `${barMax > 0 ? (b.n / barMax) * 100 : 0}%` }}
                            />
                          </div>
                          {b.price !== undefined && (
                            <div className="mt-1 font-mono text-2xs text-ink-500">평균 가격 {int(b.price)}원</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* The chat fills its column. From xl it takes the map card's
              height instead of setting the row's, so a long conversation
              scrolls inside the panel. */}
          <div className="relative h-[36rem] xl:h-auto xl:min-h-[32rem]">
            <div className="h-full xl:absolute xl:inset-0">
              <StationChatPanel />
            </div>
          </div>
        </div>

        {rows.length > 0 && (
          <div className="card mt-4 overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>시도</th>
                  <th className="text-right">주유소</th>
                  {view.brands.map((brand) => (
                    <th key={brand} className={brand === OWN_BRAND ? 'text-right text-accent-300' : 'text-right'}>
                      {brandLabel(brand)}
                    </th>
                  ))}
                  <th className="text-right">GS칼텍스 비중</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>전국</td>
                  <td className="text-right font-mono text-xs">{int(view.total)}</td>
                  {view.brands.map((brand) => (
                    <td
                      key={brand}
                      className={`text-right font-mono text-xs ${brand === OWN_BRAND ? 'text-accent-300' : ''}`}
                    >
                      {int(view.national.get(brand) ?? 0)}
                    </td>
                  ))}
                  <td className="text-right font-mono text-xs">{share(own, view.total)}</td>
                </tr>
                {view.sidos.map((s) => {
                  const isPicked = selected === s.sido;
                  return (
                    <tr key={s.sido} className={isPicked ? '[&>td]:bg-ink-800' : undefined}>
                      <td>
                        <button
                          type="button"
                          aria-pressed={isPicked}
                          onClick={() => setPicked(isPicked ? null : s.sido)}
                          className="text-left transition-colors hover:text-accent-300"
                        >
                          {sidoLabel(s.sido)}
                        </button>
                      </td>
                      <td className="text-right font-mono text-xs">{int(s.total)}</td>
                      {view.brands.map((brand) => {
                        const n = s.byBrand.get(brand) ?? 0;
                        const tone = n === 0 ? 'text-ink-500' : brand === OWN_BRAND ? 'text-accent-300' : '';
                        return (
                          <td key={brand} className={`text-right font-mono text-xs ${tone}`}>{int(n)}</td>
                        );
                      })}
                      <td className="text-right font-mono text-xs">
                        {share(s.byBrand.get(OWN_BRAND) ?? 0, s.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="권역 경쟁 지도"
              scenarioCode="H"
              personaLabel={personaLabel(active)}
              sources={['real:GasStation']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`network-map-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
