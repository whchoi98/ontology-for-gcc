'use client';

// 시도 choropleth of South Korea: one number per 시도 on a single sequential
// ramp, a readout for the 시도 under the pointer, optional selection, and a
// legend with the lowest and highest value. The outlines are the static
// GeoJSON under public/geo, projected with d3-geo. Calls no API.

import { useEffect, useMemo, useState } from 'react';
import type { ExtendedFeatureCollection } from 'd3-geo';

type Props = {
  /** Value per 시도, keyed by the short name Neptune stores (`서울`) or the
   *  official name the GeoJSON carries (`서울특별시`). A 시도 without a key
   *  is drawn as "no data", not as zero. */
  data: Record<string, number>;
  geoUrl?: string;
  /** Unit after a value in the readout and the legend: `곳`, `건`. */
  unit?: string;
  /** The selected 시도, by short name. */
  selected?: string | null;
  /** Makes each 시도 a toggle. Called with `null` when the selection is cleared. */
  onSelect?: (sido: string | null) => void;
  className?: string;
};

// Neptune `sido_nm` (short) ↔ GeoJSON `properties.name` (official, KOSTAT 2018).
const SHORT_TO_LONG: Record<string, string> = {
  '서울': '서울특별시', '부산': '부산광역시', '대구': '대구광역시',
  '인천': '인천광역시', '광주': '광주광역시', '대전': '대전광역시',
  '울산': '울산광역시', '세종': '세종특별자치시',
  '경기': '경기도', '강원': '강원도',
  '충북': '충청북도', '충남': '충청남도',
  '전북': '전라북도', '전남': '전라남도',
  '경북': '경상북도', '경남': '경상남도',
  '제주': '제주특별자치도',
};
const LONG_TO_SHORT: ReadonlyMap<string, string> = new Map(
  Object.entries(SHORT_TO_LONG).map(([short, long]) => [long, short]),
);

// Where each name sits, as [lon, lat]: inside its own 시도, at a wide part of
// it, clear of the neighbouring names down to a map about 460px wide. The
// centroid will not do: 경기's lands on 서울's name and 인천's is in the sea.
// A 시도 not listed is named at its centroid.
const LABEL_AT: Record<string, [number, number]> = {
  '서울': [126.98, 37.56], '부산': [129.19, 35.30], '대구': [128.64, 35.90],
  '인천': [126.52, 37.48], '광주': [126.87, 35.14], '대전': [127.36, 36.36],
  '울산': [129.15, 35.61], '세종': [127.20, 36.67], '경기': [127.45, 37.38],
  '강원': [128.28, 37.68], '충북': [127.81, 36.91], '충남': [126.87, 36.43],
  '전북': [127.08, 35.78], '전남': [126.75, 34.84], '경북': [128.87, 36.43],
  '경남': [128.07, 35.33], '제주': [126.59, 33.41],
};

// viewBox. 16:15 is the shape of the country with 울릉도 and 독도 included.
const VIEW_W = 640;
const VIEW_H = 600;
const PAD = 16;

// The ramp, lowest value first: ink-800 → accent-700 → accent-400. Low values
// stay close to the canvas, high values come forward.
const RAMP: readonly (readonly [number, number, number])[] = [
  [0x23, 0x23, 0x25],
  [0x00, 0x50, 0xa0],
  [0x62, 0xa1, 0xde],
];
const NO_DATA = '#19191b';   // ink-900
const HAIRLINE = '#2b2b2e';  // ink-700
const HOVERED = '#a1a1a6';   // ink-400
const SELECTED = '#f5f5f6';  // ink-50
/** From this position on the ramp the fill is light enough to need dark text. */
const DARK_TEXT_FROM = 0.75;
const LEGEND_STEPS = 24;

/** Colour at `t` (0 lowest … 1 highest) on the ramp. */
function rampColor(t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const [r, g, b] = RAMP[i].map((from, k) => Math.round(from + (RAMP[i + 1][k] - from) * f));
  return `rgb(${r}, ${g}, ${b})`;
}

interface Shape {
  short: string;
  long: string;
  /** SVG path in viewBox units. */
  d: string;
  /** Where the name sits, in viewBox units. */
  x: number;
  y: number;
}

async function buildShapes(url: string): Promise<Shape[]> {
  // The outlines are a static file of this app, not an API route, so they are
  // fetched directly and not through the API client.
  const [d3, res] = await Promise.all([import('d3-geo'), fetch(url)]);
  if (!res.ok) throw new Error(`GeoJSON ${res.status}`);
  const geo = (await res.json()) as ExtendedFeatureCollection;
  if (!Array.isArray(geo.features) || geo.features.length === 0) throw new Error('GeoJSON has no features');

  const projection = d3.geoMercator().fitExtent([[PAD, PAD], [VIEW_W - PAD, VIEW_H - PAD]], geo);
  // One decimal is a tenth of a viewBox unit; the default three only make the
  // path strings (megabytes for this file) a third longer.
  const path = d3.geoPath(projection).digits(1);

  const shapes: Shape[] = [];
  for (const feature of geo.features) {
    const props = (feature.properties ?? {}) as { name?: unknown; SIDO_NM?: unknown };
    const name = typeof props.name === 'string' ? props.name
      : typeof props.SIDO_NM === 'string' ? props.SIDO_NM : '';
    const d = path(feature);
    if (!name || !d) continue;
    const short = LONG_TO_SHORT.get(name) ?? name;
    const anchor = LABEL_AT[short];
    const [x, y] = (anchor && projection(anchor)) || path.centroid(feature);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    shapes.push({ short, long: SHORT_TO_LONG[short] ?? name, d, x, y });
  }
  if (shapes.length === 0) throw new Error('GeoJSON has no named features');
  return shapes;
}

// The file is large and the projection is the same for every mount, so the
// shapes are built once per URL. A failed load is not kept: the next mount
// tries again.
const shapeCache = new Map<string, Promise<Shape[]>>();

function loadShapes(url: string): Promise<Shape[]> {
  let pending = shapeCache.get(url);
  if (!pending) {
    pending = buildShapes(url);
    shapeCache.set(url, pending);
    pending.catch(() => shapeCache.delete(url));
  }
  return pending;
}

const fmt = (v: number) => v.toLocaleString('ko-KR');

export default function KoreaChoropleth({
  data,
  geoUrl = '/geo/skorea-provinces.geojson',
  unit = '',
  selected = null,
  onSelect,
  className = '',
}: Props) {
  const [shapes, setShapes] = useState<Shape[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setFailed(false);
    loadShapes(geoUrl).then(
      (loaded) => { if (live) setShapes(loaded); },
      () => { if (live) { setShapes(null); setFailed(true); } },
    );
    return () => { live = false; };
  }, [geoUrl]);

  // Values by short name, whichever name the caller keyed them by.
  const values = useMemo(() => {
    const out = new Map<string, number>();
    for (const [key, v] of Object.entries(data)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const short = LONG_TO_SHORT.get(key) ?? key;
      out.set(short, (out.get(short) ?? 0) + v);
    }
    return out;
  }, [data]);

  // The ramp spans the values that are on the map, not every key passed in.
  const onMap = (shapes ?? [])
    .map((s) => values.get(s.short))
    .filter((v): v is number => v !== undefined);
  const min = onMap.length > 0 ? Math.min(...onMap) : null;
  const max = onMap.length > 0 ? Math.max(...onMap) : null;
  const position = (v: number) => (min !== null && max !== null && max > min ? (v - min) / (max - min) : 1);
  const someMissing = shapes !== null && onMap.length < shapes.length;

  const focus = hover ?? selected;
  const focusShape = shapes?.find((s) => s.short === focus);
  const focusValue = focusShape ? values.get(focusShape.short) : undefined;
  const hoverShape = shapes?.find((s) => s.short === hover);
  const selectedShape = shapes?.find((s) => s.short === selected);

  const toggle = (short: string) => onSelect?.(selected === short ? null : short);

  return (
    <figure className={className}>
      <div className="relative aspect-[16/15] overflow-hidden rounded-lg border border-ink-700 bg-ink-975">
        {shapes ? (
          <>
            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              className="absolute inset-0 h-full w-full"
              role="group"
              aria-label="시도별 지도"
            >
              {shapes.map((s) => {
                const v = values.get(s.short);
                const text = v === undefined ? '자료 없음' : `${fmt(v)}${unit}`;
                return (
                  <path
                    key={s.short}
                    d={s.d}
                    fill={v === undefined ? NO_DATA : rampColor(position(v))}
                    stroke={HAIRLINE}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    // Focus is shown by the outline drawn below; the default
                    // ring would box the whole bounding rectangle of a 시도.
                    className={onSelect ? 'cursor-pointer outline-none' : 'outline-none'}
                    aria-label={`${s.long} ${text}`}
                    onMouseEnter={() => setHover(s.short)}
                    onMouseLeave={() => setHover((h) => (h === s.short ? null : h))}
                    {...(onSelect && {
                      role: 'button',
                      tabIndex: 0,
                      'aria-pressed': selected === s.short,
                      onClick: () => toggle(s.short),
                      onFocus: () => setHover(s.short),
                      onBlur: () => setHover((h) => (h === s.short ? null : h)),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggle(s.short);
                        }
                      },
                    })}
                  >
                    <title>{`${s.long} ${text}`}</title>
                  </path>
                );
              })}
              {/* Outlines go last so a neighbour's fill cannot cover them. */}
              {hoverShape && hoverShape !== selectedShape && (
                <path d={hoverShape.d} fill="none" stroke={HOVERED} strokeWidth={1}
                  vectorEffect="non-scaling-stroke" pointerEvents="none" />
              )}
              {selectedShape && (
                <path d={selectedShape.d} fill="none" stroke={SELECTED} strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke" pointerEvents="none" />
              )}
            </svg>

            {/* Names are HTML over the SVG so they keep one size (11px) at
                any map width. */}
            <div className="pointer-events-none absolute inset-0" aria-hidden>
              {shapes.map((s) => {
                const v = values.get(s.short);
                const tone = v === undefined ? 'text-ink-500'
                  : position(v) >= DARK_TEXT_FROM ? 'text-ink-950' : 'text-ink-200';
                return (
                  <span
                    key={s.short}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-2xs ${tone}`}
                    style={{ left: `${(s.x / VIEW_W) * 100}%`, top: `${(s.y / VIEW_H) * 100}%` }}
                  >
                    {s.short}
                  </span>
                );
              })}
            </div>

            {/* Bottom right is open sea on this projection. */}
            {focusShape && (
              <div className="pointer-events-none absolute bottom-3 right-3 rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-right">
                <div className="text-xs text-ink-400">{focusShape.long}</div>
                <div className="font-mono text-sm text-ink-100">
                  {focusValue === undefined ? '자료 없음' : `${fmt(focusValue)}${unit}`}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-ink-500">
            {failed ? '지도를 불러오지 못했습니다. 수치는 아래 표에서 볼 수 있습니다' : '지도를 불러오고 있습니다'}
          </p>
        )}
      </div>

      {shapes && min !== null && max !== null && (
        <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-2xs text-ink-500">
          <span className="flex items-center gap-2">
            <span>{fmt(min)}</span>
            <span className="flex h-2 w-40 overflow-hidden rounded-sm" aria-hidden>
              {Array.from({ length: LEGEND_STEPS }, (_, i) => (
                <span key={i} className="flex-1" style={{ backgroundColor: rampColor(i / (LEGEND_STEPS - 1)) }} />
              ))}
            </span>
            <span>{fmt(max)}{unit}</span>
          </span>
          {someMissing && (
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm border border-ink-700" style={{ backgroundColor: NO_DATA }} aria-hidden />
              자료 없음
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}
