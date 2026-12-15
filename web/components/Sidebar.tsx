'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity, Brain, Code2, Database, GitBranch, HardDrive, Home, ListTree, Network,
  ShieldCheck, Workflow, type LucideIcon,
} from 'lucide-react';

import { CLASSES } from '@/lib/ontology-meta';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel, topScenarios } from '@/lib/personas';
import { SCENARIOS } from '@/lib/scenarios';
import { SidebarAuth } from './SidebarAuth';
import { CompanyLogo } from './CompanyLogo';

type Item = {
  href: string;
  icon: LucideIcon;
  label: string;
  /** Quiet trailing text: a scenario letter or a class label. */
  hint?: string;
};

type Section = { title: string; items: Item[] };

const SECTIONS: Section[] = [
  {
    title: '시나리오',
    items: [
      { href: '/', icon: Home, label: '홈' },
      ...SCENARIOS.map((s) => ({ href: s.href, icon: s.icon, label: s.title, hint: s.letter })),
    ],
  },
  {
    title: '온톨로지',
    items: [
      { href: '/meta',      icon: GitBranch, label: '스키마와 표준 코드' },
      { href: '/codegraph', icon: Code2,     label: '코드 지식 그래프' },
    ],
  },
  {
    // 25 classes in domain order (고객·회원, 행동·거래, 마케팅, 주유소·상품, 약관·외부).
    title: '객체 탐색',
    items: CLASSES.map((c) => ({
      href: `/objects/${c.slug}`,
      icon: c.icon,
      label: c.ko,
      hint: c.schema,
    })),
  },
  {
    title: '파이프라인',
    items: [
      { href: '/ops/architecture', icon: Workflow,  label: '아키텍처와 동작 방식' },
      { href: '/ops/resources', icon: Network,     label: '인프라 자원 상태' },
      { href: '/ops/stores',    icon: HardDrive,   label: '데이터 저장소' },
      { href: '/ops/ingest',    icon: Database,    label: '데이터 적재' },
      { href: '/ops/guardrail', icon: ShieldCheck, label: '가드레일' },
      { href: '/ops/memory',    icon: Brain,       label: '메모리 히스토리' },
      { href: '/ops/eval',      icon: Activity,    label: '평가 결과' },
      { href: '/ops/trace',     icon: ListTree,    label: '도구 호출 트레이스' },
    ],
  },
];

function isActive(pathname: string, item: Item): boolean {
  if (item.href === '/') return pathname === '/';
  return pathname === item.href || pathname.startsWith(item.href + '/');
}

/** Three linked nodes — the product in one glyph. Flat, one colour. */
function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden className="shrink-0 text-ink-100">
      <path d="M6 6.5 14 4.5M6 7.5l5.5 7M14.5 6l-2 8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
      <circle cx="4.5" cy="7" r="2.5" fill="currentColor" />
      <circle cx="15.5" cy="4" r="2" fill="currentColor" />
      <circle cx="12" cy="15.5" r="2.5" fill="currentColor" />
    </svg>
  );
}

export function Sidebar() {
  const pathname = usePathname() ?? '/';
  const { active: persona } = useActivePersona();
  // The scenarios the active department looks at first get a mark; the order
  // of the list never changes, so a scenario stays where the eye expects it.
  const first = new Set(topScenarios(persona));
  const version = process.env.NEXT_PUBLIC_APP_VERSION;

  return (
    <aside className="w-64 shrink-0 bg-ink-975 border-r border-ink-700 flex flex-col">
      <div className="h-14 shrink-0 flex items-center justify-between gap-2 pl-5 pr-3 border-b border-ink-700">
        <div className="flex items-center gap-2 min-w-0">
          <Mark />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink-100 leading-5 truncate">Ontology GCC</div>
            <div className="text-2xs text-ink-500 leading-4 truncate">
              M&amp;M본부 데모{version ? ` · ${version}` : ''}
            </div>
          </div>
        </div>
        <CompanyLogo />
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="주 메뉴">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <div className="label px-2 pt-6 pb-2">{section.title}</div>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(pathname, item);
                const marked = section.title === '시나리오' && !!item.hint && first.has(item.hint);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      title={marked ? `${personaLabel(persona)} 부서가 먼저 보는 시나리오` : undefined}
                      className={[
                        'flex items-center gap-2 h-8 px-2 rounded-md text-sm transition-colors',
                        active
                          ? 'bg-ink-800 text-ink-100 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
                          : 'text-ink-400 hover:bg-ink-900 hover:text-ink-100',
                      ].join(' ')}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-ink-100' : 'text-ink-500'}`} strokeWidth={1.5} />
                      <span className="flex-1 min-w-0 truncate">{item.label}</span>
                      {marked && <span className="shrink-0 w-1 h-1 rounded-full bg-accent-400" aria-hidden />}
                      {item.hint && (
                        <span className={`shrink-0 font-mono text-2xs ${marked ? 'text-accent-300' : 'text-ink-500'}`}>
                          {item.hint}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-ink-700 px-5 py-3 text-2xs text-ink-500 truncate" title="실 코호트 + 합성 룩어라이크 + 외부 데이터 (Opinet, 기상청, 소비지수)">
        실 코호트 + 합성 + 외부 (Opinet, 기상청)
      </div>

      <SidebarAuth />
    </aside>
  );
}
