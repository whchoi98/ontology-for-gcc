'use client';

// Home: the 14 scenarios in the order the active department looks at them,
// next to the 25 ontology classes by domain with the node counts Neptune
// reports. Names come from lib/scenarios.ts and lib/ontology-meta.ts; counts
// are live, never written here.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { DomainGlyph } from '@/components/DomainGlyph';
import { opsIngest } from '@/lib/api-client';
import { CLASSES, DOMAINS, RELATIONS, classesIn } from '@/lib/ontology-meta';
import { useActivePersona } from '@/lib/persona-context';
import { personaMeta } from '@/lib/personas';
import { SCENARIOS, scenariosFor, type Scenario } from '@/lib/scenarios';

type Counts = { state: 'loading' | 'ready' | 'failed'; byLabel: Map<string, number> };

function ScenarioList({ items }: { items: Scenario[] }) {
  return (
    <ul className="card divide-y divide-ink-700 overflow-hidden">
      {items.map((s) => (
        <li key={s.letter}>
          <Link
            href={s.href}
            className="group flex h-14 items-center gap-3 px-4 transition-colors hover:bg-ink-800"
          >
            <span className="tag w-6 justify-center px-0">{s.letter}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink-100">{s.title}</span>
              <span className="block truncate text-xs text-ink-400">{s.desc}</span>
            </span>
            <ArrowRight
              className="h-4 w-4 shrink-0 text-ink-500 opacity-0 transition-opacity group-hover:opacity-100"
              strokeWidth={1.5}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  const { active } = useActivePersona();
  const persona = personaMeta(active);
  const { first, rest } = scenariosFor(persona.priority);

  const [counts, setCounts] = useState<Counts>({ state: 'loading', byLabel: new Map() });
  useEffect(() => {
    let alive = true;
    opsIngest()
      .then((res) => {
        if (!alive) return;
        // A negative count is the API's "Neptune did not answer" marker.
        const byLabel = new Map(
          (res.counts ?? []).filter((c) => c.count >= 0).map((c) => [c.class, c.count] as const),
        );
        setCounts({ state: byLabel.size > 0 ? 'ready' : 'failed', byLabel });
      })
      .catch(() => { if (alive) setCounts({ state: 'failed', byLabel: new Map() }); });
    return () => { alive = false; };
  }, []);

  const countOf = (label: string, schema: string) =>
    counts.byLabel.get(label) ?? counts.byLabel.get(schema);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="홈"
        meta={`시나리오 ${SCENARIOS.length}개, 클래스 ${CLASSES.length}개, 관계 ${RELATIONS.length}개`}
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-8 pb-20">
        <div className="max-w-3xl">
          <h2 className="text-2xl font-medium leading-8 text-ink-100">
            고객, 캠페인, 주유 거래를 하나의 온톨로지로 연결합니다
          </h2>
          <p className="mt-3 text-sm leading-6 text-ink-400">
            GS칼텍스 M&amp;M본부의 마케팅, 고객전략, 데이터·AI, CRM·회원사업, 리테일영업 담당자가
            같은 지식 그래프에 각자의 질문을 합니다. 오른쪽 위에서 부서를 바꾸면 시나리오 순서와
            답변 관점이 그 부서의 KPI 기준으로 바뀝니다.
          </p>
        </div>

        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <section aria-labelledby="home-scenarios">
            <h3 id="home-scenarios" className="label h-6">
              {persona.label} 부서가 먼저 보는 시나리오
            </h3>
            <ScenarioList items={first} />

            {rest.length > 0 && (
              <>
                <h3 className="label mt-6 h-6">그 밖의 시나리오</h3>
                <ScenarioList items={rest} />
              </>
            )}
          </section>

          <section aria-labelledby="home-ontology">
            <div className="flex h-6 items-start justify-between">
              <h3 id="home-ontology" className="label">온톨로지 클래스</h3>
              <Link href="/meta" className="text-xs text-ink-400 transition-colors hover:text-ink-100">
                스키마 전체 보기
              </Link>
            </div>

            <div className="card overflow-hidden">
              {DOMAINS.map((d, i) => (
                <div key={d.id} className={i > 0 ? 'border-t border-ink-700' : undefined}>
                  <div className="flex h-8 items-center gap-2 bg-ink-800 px-4 text-xs text-ink-400">
                    <DomainGlyph domain={d} />
                    {d.ko}
                    {i === 0 && <span className="ml-auto font-mono text-2xs text-ink-500">노드 수</span>}
                  </div>
                  <ul>
                    {classesIn(d.id).map((c) => {
                      const n = countOf(c.label, c.schema);
                      return (
                        <li key={c.slug}>
                          <Link
                            href={`/objects/${c.slug}`}
                            className="flex h-8 items-center gap-3 px-4 text-sm transition-colors hover:bg-ink-800"
                          >
                            <span className="w-24 shrink-0 truncate text-ink-100">{c.ko}</span>
                            <span className="hidden w-40 shrink-0 truncate font-mono text-2xs text-ink-500 sm:block">
                              {c.label}
                            </span>
                            <span className="hidden min-w-0 flex-1 truncate text-xs text-ink-400 md:block">
                              {c.desc}
                            </span>
                            <span className="ml-auto w-20 shrink-0 text-right font-mono text-xs text-ink-100">
                              {n === undefined ? '' : n.toLocaleString('ko-KR')}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            {counts.state === 'failed' && (
              <p className="mt-2 text-xs text-ink-500">
                노드 수를 불러오지 못했습니다. 클래스 목록과 링크는 그대로 쓸 수 있습니다
              </p>
            )}
          </section>
        </div>

        <footer className="mt-10 border-t border-ink-700 pt-6">
          <p className="max-w-3xl text-xs leading-5 text-ink-500">
            고객 데이터는 비식별 실 코호트와 합성 룩어라이크로 구성되어 있습니다. 주유소와 유가는 Opinet,
            행정구역은 KOSTAT 코드, 날씨는 기상청 관측을 기준으로 매핑했습니다.
          </p>
        </footer>
      </div>
    </div>
  );
}
