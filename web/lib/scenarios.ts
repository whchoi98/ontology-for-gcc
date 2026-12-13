// The 14 scenarios (A–N) as the web lists them: letter, route, title, one line
// on what the page answers, and icon. The sidebar, home and the guided tour
// read this, so a scenario has one name everywhere.
//
// `desc` says what the user gets, in plain words. What the page runs on
// (models, indexes, queries) belongs in that page's ScenarioHeader `tech`
// line, next to the code that does it.

import {
  AlertTriangle, BarChart3, Cloud, Compass, CreditCard, GitMerge, Layers,
  Map as MapIcon, Megaphone, MessageSquare, Radio, Search, ShieldCheck, Users,
  type LucideIcon,
} from "lucide-react";

export interface Scenario {
  letter: string;
  href: string;
  title: string;
  desc: string;
  icon: LucideIcon;
}

export const SCENARIOS: readonly Scenario[] = [
  { letter: "A", href: "/search",          title: "하이브리드 검색",   desc: "문장으로 클래스, 시나리오, 고객 프로필을 찾고 관련 노드의 이웃을 봅니다",   icon: Search },
  { letter: "B", href: "/chat",            title: "페르소나 챗봇",     desc: "부서 관점으로 질문하면 Cally가 도구를 호출해 근거와 함께 답합니다",       icon: MessageSquare },
  { letter: "C", href: "/insights",        title: "인사이트 카드",     desc: "유종별 추이를 집계해 차트와 요약 보고서로 만듭니다",                      icon: BarChart3 },
  { letter: "D", href: "/persona-match",   title: "페르소나 매칭",     desc: "고객 한 명의 KPI를 5개 부서 가중치로 점수화합니다",                       icon: Users },
  { letter: "E", href: "/cluster",         title: "고객 클러스터링",   desc: "행동 특징으로 고객을 6개 군집으로 나누고 이름을 붙입니다",                icon: Layers },
  { letter: "F", href: "/lookalike",       title: "룩어라이크 확장",   desc: "시드 고객과 닮은 고객을 유사도 상위에서 찾습니다",                        icon: GitMerge },
  { letter: "G", href: "/campaign-roi",    title: "캠페인 ROI",        desc: "쿠폰 금액과 타겟으로 전환과 ROI를 시뮬레이션합니다",                      icon: Megaphone },
  { letter: "H", href: "/network-map",     title: "권역 경쟁 지도",    desc: "시도별 주유소 분포와 GS칼텍스 대 경쟁사 구성을 지도로 봅니다",            icon: MapIcon },
  { letter: "I", href: "/compliance",      title: "약관·가드레일",     desc: "고객의 약관 동의 상태로 발송 가능 여부를 확인합니다",                     icon: ShieldCheck },
  { letter: "J", href: "/external-signal", title: "외부 시그널 융합",  desc: "소비 지수, 앱 행동, 설문 응답을 한 고객 기준으로 묶어 설명합니다",       icon: Radio },
  { letter: "K", href: "/outlier",         title: "이상 행동 탐지",    desc: "유종 전환과 혼유 같은 행동 변화를 찾습니다",                              icon: AlertTriangle },
  { letter: "L", href: "/payment",         title: "결제·멤버십",       desc: "결제 수단, 가격, 채널별 거래 구성을 분석합니다",                          icon: CreditCard },
  { letter: "M", href: "/journey",         title: "고객 통합 여정",    desc: "앱, 거래, 약관, 쿠폰 이벤트를 한 타임라인으로 봅니다",                    icon: Compass },
  { letter: "N", href: "/weather",         title: "날씨 × 주유 상관",  desc: "날씨 관측에 주유 거래를 붙여 강수량과 거래 수의 상관을 계산합니다",      icon: Cloud },
];

const BY_LETTER: ReadonlyMap<string, Scenario> = new Map(SCENARIOS.map((s) => [s.letter, s]));

export function scenarioByLetter(letter: string): Scenario | undefined {
  return BY_LETTER.get(letter);
}

/** Scenarios in the order a department looks at them: its priority list
 *  first, the rest in A–N order. */
export function scenariosFor(priority: readonly string[]): { first: Scenario[]; rest: Scenario[] } {
  const first = priority.map((l) => BY_LETTER.get(l)).filter((s): s is Scenario => !!s);
  const seen = new Set(first.map((s) => s.letter));
  return { first, rest: SCENARIOS.filter((s) => !seen.has(s.letter)) };
}
