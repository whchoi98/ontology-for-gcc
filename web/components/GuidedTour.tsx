'use client';

// Guided tour: an opening step, the 14 scenarios in A–N order, and a closing
// step for the ontology pages. Opens on the first visit (localStorage gate)
// and from the button in the page header.
//
// Titles and one-line descriptions come from lib/scenarios.ts, so a scenario
// has the same name here as in the sidebar. This file only adds what to try.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { SCENARIOS } from '@/lib/scenarios';

const STORAGE_KEY = 'ontology-gcc.tour-seen';

type Step = {
  /** Scenario letter (A–N), or 시작 / 온톨로지 for the two framing steps. */
  badge: string;
  title: string;
  href: string;
  desc: string;
  tryIt: string;
};

// One thing to try per scenario. Each line names an input the page has.
const TRY_IT: Record<string, string> = {
  A: '"고급휘발유에 충성도가 높은 30대 직장인"을 검색해 가까운 문서의 순위와 아래 그래프의 이웃 노드를 확인합니다',
  B: '입력창 위의 부서별 예시 질문을 하나 고릅니다. 답변 아래에서 호출된 도구와 입력값을 펼쳐 볼 수 있습니다',
  C: '생성을 실행해 유종별 추이 차트와 요약을 읽습니다. 부서를 바꾸면 같은 집계에 다른 관점의 요약이 붙습니다',
  D: '고객 번호 1,2,3,4,5를 입력해 고객마다 다섯 부서의 점수가 어떻게 나오는지 비교합니다',
  E: '군집 생성을 실행해 군집별 고객 수, 평균 특징, 붙은 이름을 확인합니다',
  F: '시드 1,2,3에 상위 20%를 선택해 확장된 고객의 연령, 등급, 지역 분포를 확인합니다',
  G: '쿠폰 1,000원, 30일 예시로 실행해 추정 전환율과 캠페인 집계의 평균 ROI를 확인합니다',
  H: '지도에서 시도를 골라 브랜드별 주유소 수를 보고, 옆의 대화창에 가까운 주유소를 물어봅니다',
  I: '고객 번호와 발송 내용을 입력해 약관 동의 기준으로 발송 가능한 고객과 차단되는 고객을 나눠 봅니다',
  J: '고객 번호 1을 입력해 소비 지수, 앱 이벤트, 설문 건수가 한 고객 기준으로 묶인 결과와 설명을 읽습니다',
  K: '혼유 패턴을 선택해 탐지를 실행하고 찾은 고객 목록과 요약을 확인합니다',
  L: '시도를 비워 전국 기준으로 분석한 다음, 시도를 입력해 결제 수단 구성이 어떻게 달라지는지 비교합니다',
  M: '고객 번호 1을 입력해 앱, 거래, 약관, 쿠폰 이벤트가 시간순으로 놓인 타임라인을 봅니다',
  N: '서울 예시를 골라 강수량과 거래 수의 상관계수와 차트를 확인합니다',
};

const STEPS: Step[] = [
  {
    badge: '시작',
    title: '가이드 투어',
    href: '/',
    desc: 'GS칼텍스 M&M본부의 다섯 부서가 같은 고객 온톨로지를 각자의 KPI로 보는 데모입니다. 시나리오 14개와 객체 탐색, 온톨로지, 운영 화면이 왼쪽 메뉴에 있습니다',
    tryIt: '오른쪽 위에서 부서를 고릅니다. 메뉴의 우선 시나리오 표시, 홈의 추천 순서, 챗봇의 답변 관점이 그 부서 기준으로 바뀝니다',
  },
  ...SCENARIOS.map((s) => ({
    badge: s.letter,
    title: s.title,
    href: s.href,
    desc: s.desc,
    tryIt: TRY_IT[s.letter] ?? '',
  })),
  {
    badge: '온톨로지',
    title: '스키마와 객체 탐색',
    href: '/meta',
    desc: '시나리오가 읽는 데이터의 구조를 봅니다. 클래스 25개와 관계 31개, 표준 코드 매핑, 검증 결과가 있고, 객체 탐색에서는 클래스별 목록과 1-hop 관계를 볼 수 있습니다',
    tryIt: '왼쪽 메뉴의 객체 탐색에서 고객을 열고, 목록에서 한 명을 골라 연결된 거래, 쿠폰, 약관 객체를 따라갑니다',
  },
];

export function GuidedTour() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) {
        const t = setTimeout(() => setOpen(true), 500);
        return () => clearTimeout(t);
      }
    } catch { /* storage unavailable: the button still opens the tour */ }
  }, []);

  const close = () => {
    setOpen(false);
    try { localStorage.setItem(STORAGE_KEY, '1'); } catch { /* ignore */ }
    triggerRef.current?.focus();
  };

  // Keyboard: Escape closes, arrows step. Focus moves into the dialog on open.
  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') setStep((s) => Math.min(STEPS.length - 1, s + 1));
      else if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // `close` only touches refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cur = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => { setStep(0); setOpen(true); }}
        className="btn btn-secondary btn-sm"
        aria-haspopup="dialog"
      >
        <Play strokeWidth={1.5} />
        가이드
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tour-title"
            tabIndex={-1}
            className="pop-in relative mx-4 w-full max-w-2xl rounded-xl border border-ink-700 bg-ink-900 shadow-[0_8px_24px_rgb(0_0_0/0.4)] outline-none"
          >
            <button
              type="button"
              onClick={close}
              className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
              aria-label="닫기"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <div className="p-6">
              <div className="mb-2 flex items-center gap-2">
                <span className="tag">{cur.badge}</span>
                <span className="font-mono text-2xs text-ink-500">
                  {step + 1} / {STEPS.length}
                </span>
              </div>
              <h2 id="tour-title" className="mb-3 text-lg font-medium text-ink-100">{cur.title}</h2>

              {/* Fixed heights keep the buttons in one place from step to step. */}
              <p className="mb-4 min-h-[72px] text-sm leading-6 text-ink-100">{cur.desc}</p>

              <div className="mb-6 min-h-[88px] rounded-md border border-ink-700 bg-ink-800 p-3">
                <div className="label mb-1">해볼 것</div>
                <p className="text-sm leading-6 text-ink-100">{cur.tryIt}</p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  disabled={step === 0}
                  className="btn btn-ghost btn-sm"
                >
                  <ChevronLeft strokeWidth={1.5} />
                  이전
                </button>

                <Link href={cur.href} onClick={close} className="btn btn-primary btn-sm">
                  이 화면 열기
                  <ArrowRight strokeWidth={1.5} />
                </Link>

                {last ? (
                  <button type="button" onClick={close} className="btn btn-secondary btn-sm">
                    완료
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                    className="btn btn-secondary btn-sm"
                  >
                    다음
                    <ChevronRight strokeWidth={1.5} />
                  </button>
                )}
              </div>

              <div className="mt-6 flex justify-center gap-1">
                {STEPS.map((s, i) => (
                  <button
                    key={s.badge}
                    type="button"
                    onClick={() => setStep(i)}
                    className={[
                      'h-1.5 rounded-full transition-colors',
                      i === step ? 'w-8 bg-ink-100' : 'w-1.5 bg-ink-700 hover:bg-ink-600',
                    ].join(' ')}
                    aria-label={`${s.badge} ${s.title}`}
                    aria-current={i === step ? 'step' : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
