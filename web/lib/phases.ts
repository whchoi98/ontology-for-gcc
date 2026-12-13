// Labels for the `phase` events the scenario streams send. The name is what
// the API emits (`{"type":"phase","data":{"name":"aggregated","count":12}}`);
// the label says what happened, in the user's words. A name that is not
// listed here is shown as it came, so a new phase is visible before it is
// named.
//
// One name can mean different things in two streams (`compute_done`,
// `detecting`). A page whose stream needs its own wording passes it to
// `useSseRun(labels)`; those labels win over the ones below.

export interface PhaseChip {
  name: string;
  label: string;
}

const LABELS: Record<string, string> = {
  querying:            '데이터 조회',
  querying_neptune:    '그래프 조회',
  query_done:          '조회 완료',
  neptune_done:        '그래프 조회 완료',
  aggregating:         '집계',
  aggregated:          '집계 완료',
  fetching_features:   '고객 특징 조회',
  computing:           '계산',
  scoring:             '점수 계산',
  clustering:          '군집화',
  labeling:            '군집 이름 붙이기',
  embedding:           '임베딩 생성',
  similarity:          '유사도 검색',
  detecting:           '패턴 탐지',
  merging:             '시간순 병합',
  compute_done:        '계산 완료',
  reranked:            '순위 결합',
  subgraph:            '관계 조회',
  rendering_chart:     '차트 그리기',
  chart_ready:         '차트 완료',
  narrative_streaming: '설명 작성',
  narrative_done:      '설명 완료',
  summary_streaming:   '요약 작성',
  summary_done:        '요약 완료',
};

interface PhaseData {
  name?: unknown;
  label?: unknown;
  count?: unknown;
  n?: unknown;
  nodes?: unknown;
  len?: unknown;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Chip for one `phase` event. A count the event carries is appended:
 *  rows (`count`, `n`, `nodes`) as "12건", text length (`len`) as "840자".
 *  The event's free-text `desc` is not shown: it is written for the log and
 *  repeats figures the page reads from the result. `own` holds the labels
 *  of the page's own stream. */
export function phaseChip(data: PhaseData, own?: Readonly<Record<string, string>>): PhaseChip | null {
  if (typeof data.name !== 'string' || !data.name) return null;
  const base = (typeof data.label === 'string' && data.label)
    || own?.[data.name] || LABELS[data.name] || data.name;
  const rows = num(data.count) ?? num(data.n) ?? num(data.nodes);
  const len = num(data.len);
  let label = base;
  if (rows !== null) label = `${base} ${rows.toLocaleString('ko-KR')}건`;
  else if (len !== null) label = `${base} ${len.toLocaleString('ko-KR')}자`;
  return { name: data.name, label };
}
