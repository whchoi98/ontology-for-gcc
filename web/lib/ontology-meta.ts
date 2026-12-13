// The 25 ontology classes as the web shows them: Korean name, one-line
// description, icon and the domain each belongs to. The sidebar, home, the
// meta page, the object explorer and the graph legend all read this, so a
// class looks the same wherever it appears.
//
// Slugs and Neptune labels mirror `_TYPE_REGISTRY` in api/routers/objects.py;
// schema names and relationships mirror `ALL_CLASSES` / `ALL_RELATIONS` in
// data/schemas.py. `tests/api/test_web_contract.py` fails when any of it
// drifts. Node counts are not kept here — they are read live from
// `/api/ops/live/ingest`.

import {
  BadgeCheck, BarChart3, Building2, ClipboardList, Clock, Cloud, CreditCard,
  Crown, FileCheck2, Fuel, Gift, Layers, Lightbulb, Mail, Map as MapIcon,
  Megaphone, PhoneCall, ScrollText, Smartphone, Tag, Ticket, TrendingUp,
  Users, Droplet, Package,
  type LucideIcon,
} from "lucide-react";

export type DomainId = "customer" | "behavior" | "marketing" | "station" | "context";

/** Cytoscape node shapes used as the second (colour-blind-safe) encoding. */
export type DomainShape = "round-rectangle" | "diamond" | "hexagon" | "triangle" | "ellipse";

export interface Domain {
  /** One of the five domains, or `unknown` for a label the registry lacks. */
  id: DomainId | "unknown";
  ko: string;
  /** Graph mark colour. Every pair clears the normal-vision floor on the dark
   *  surface; magenta / aqua are told apart by shape under deuteranopia. */
  color: string;
  shape: DomainShape;
}

export const DOMAINS: readonly (Domain & { id: DomainId })[] = [
  { id: "customer",  ko: "고객·회원",   color: "#338ced", shape: "round-rectangle" },
  { id: "behavior",  ko: "행동·거래",   color: "#d28e05", shape: "diamond" },
  { id: "marketing", ko: "마케팅",      color: "#e24d8b", shape: "triangle" },
  { id: "station",   ko: "주유소·상품", color: "#00a888", shape: "ellipse" },
  { id: "context",   ko: "약관·외부",   color: "#b9b9be", shape: "hexagon" },
];

export interface ClassMeta {
  /** URL slug: `/objects/<slug>` and `/api/objects/<slug>`. */
  slug: string;
  /** Neptune node label (what a subgraph node carries). */
  label: string;
  /** Pydantic class name in data/schemas.py. Differs from `label` for
   *  SurveyResponse (loaded as `Survey`) and CampaignSms (`CampaignSMS`). */
  schema: string;
  ko: string;
  desc: string;
  domain: DomainId;
  icon: LucideIcon;
}

export const CLASSES: readonly ClassMeta[] = [
  { slug: "customer",             label: "Customer",            schema: "Customer",            ko: "고객",         desc: "비식별고객번호 기준 고객. 실 코호트와 합성 룩어라이크를 data_depth로 구분",  domain: "customer",  icon: Users },
  { slug: "persona",              label: "Persona",             schema: "Persona",             ko: "부서 페르소나", desc: "M&M본부 5개 부서와 부서별 KPI 초점",                                       domain: "customer",  icon: BadgeCheck },
  { slug: "cluster",              label: "Cluster",             schema: "Cluster",             ko: "클러스터",     desc: "KMeans로 나눈 행동 군집과 LLM이 붙인 이름",                                 domain: "customer",  icon: Layers },
  { slug: "segment",              label: "Segment",             schema: "Segment",             ko: "세그먼트",     desc: "시드 고객에서 룩어라이크로 넓힌 세그먼트",                                  domain: "customer",  icon: Tag },
  { slug: "member",               label: "Member",              schema: "Member",              ko: "회원 등급",    desc: "멤버십 등급과 누적 포인트",                                                 domain: "customer",  icon: Crown },

  { slug: "fuel_transaction",     label: "FuelTransaction",     schema: "FuelTransaction",     ko: "주유 거래",    desc: "주유소, 유종, 주유량, 단가, 결제 수단이 붙은 거래",                         domain: "behavior",  icon: Fuel },
  { slug: "app_event",            label: "AppEvent",            schema: "AppEvent",            ko: "앱 이벤트",    desc: "앱에서 일어난 행동 (로그인, 클릭, 쿠폰 조회 등)",                           domain: "behavior",  icon: Smartphone },
  { slug: "survey_response",      label: "Survey",              schema: "SurveyResponse",      ko: "설문 응답",    desc: "불편 요인과 자유 서술이 담긴 설문 응답",                                    domain: "behavior",  icon: ClipboardList },
  { slug: "coupon_use",           label: "CouponUse",           schema: "CouponUse",           ko: "쿠폰 사용",    desc: "쿠폰이 쓰인 거래와 할인액",                                                 domain: "behavior",  icon: Ticket },
  { slug: "payment_method",       label: "PaymentMethod",       schema: "PaymentMethod",       ko: "결제 수단",    desc: "PLCC, 신용카드, 간편결제, 포인트, 현금 등 결제 수단 카탈로그",              domain: "behavior",  icon: CreditCard },

  { slug: "campaign",             label: "Campaign",            schema: "Campaign",            ko: "캠페인",       desc: "캠페인 코드, 기간, 타겟 페르소나·클러스터·세그먼트",                        domain: "marketing", icon: Megaphone },
  { slug: "coupon",               label: "Coupon",              schema: "Coupon",              ko: "쿠폰",         desc: "발급된 쿠폰의 액면가와 유효 기간",                                          domain: "marketing", icon: Gift },
  { slug: "offer",                label: "Offer",               schema: "Offer",               ko: "오퍼",         desc: "캠페인에 속한 오퍼",                                                        domain: "marketing", icon: Package },
  { slug: "channel",              label: "Channel",             schema: "Channel",             ko: "채널",         desc: "SMS, PUSH, EMAIL, BANNER 발송 채널 카탈로그",                               domain: "marketing", icon: PhoneCall },
  { slug: "campaign_sms",         label: "CampaignSMS",         schema: "CampaignSms",         ko: "SMS 발송",     desc: "캠페인 메시지 한 건과 도달, 열람, 클릭 여부",                               domain: "marketing", icon: Mail },
  { slug: "campaign_aggregation", label: "CampaignAggregation", schema: "CampaignAggregation", ko: "캠페인 집계",  desc: "캠페인별 타겟, 도달, 전환 수와 ROI",                                        domain: "marketing", icon: BarChart3 },

  { slug: "fuel_product",         label: "FuelProduct",         schema: "FuelProduct",         ko: "유종",         desc: "보통휘발유, 고급휘발유, 경유, 등유, LPG 카탈로그",                          domain: "station",   icon: Droplet },
  { slug: "gas_station",          label: "GasStation",          schema: "GasStation",          ko: "주유소",       desc: "Opinet 주유소 코드, 시도·시군구, 상표 (GS칼텍스와 경쟁사)",                 domain: "station",   icon: Building2 },
  { slug: "fuel_price",           label: "FuelPrice",           schema: "FuelPrice",           ko: "유가 시계열",  desc: "주유소 × 유종 × 날짜별 판매가 (Opinet)",                                    domain: "station",   icon: TrendingUp },
  { slug: "region",               label: "Region",              schema: "Region",              ko: "권역",         desc: "KOSTAT 행정구역 (시도, 시군구)",                                            domain: "station",   icon: MapIcon },

  { slug: "term",                 label: "Term",                schema: "Term",                ko: "약관",         desc: "약관 코드와 필수 동의, 마케팅 수신 여부",                                   domain: "context",   icon: ScrollText },
  { slug: "term_agreement",       label: "TermAgreement",       schema: "TermAgreement",       ko: "약관 동의",    desc: "고객별 약관 동의 시점과 채널",                                              domain: "context",   icon: FileCheck2 },
  { slug: "consumption_index",    label: "ConsumptionIndex",    schema: "ConsumptionIndex",    ko: "소비 지수",    desc: "고객별 카드·앱 사용과 행동 지수",                                           domain: "context",   icon: Lightbulb },
  { slug: "weather_observation",  label: "WeatherObservation",  schema: "WeatherObservation",  ko: "기상 관측",    desc: "기상청 시도 × 날짜 × 시간대 관측 (기온, 강수, 풍속, 미세먼지)",             domain: "context",   icon: Cloud },
  { slug: "time_slot",            label: "TimeSlot",            schema: "TimeSlot",            ko: "시간대",       desc: "출근, 점심, 퇴근, 심야, 주말 시간대",                                       domain: "context",   icon: Clock },
];

const BY_SLUG: ReadonlyMap<string, ClassMeta> = new Map(CLASSES.map((c) => [c.slug, c]));
// A node may carry the Neptune label or the schema name (older loads).
const BY_LABEL: ReadonlyMap<string, ClassMeta> = new Map(
  CLASSES.flatMap((c) => [[c.label, c], [c.schema, c]] as [string, ClassMeta][]),
);
const DOMAIN_BY_ID: ReadonlyMap<DomainId, Domain> = new Map(DOMAINS.map((d) => [d.id, d]));

/** Neutral mark for a label the registry doesn't know (defensive — the API
 *  only returns registry labels). */
export const UNKNOWN_DOMAIN: Domain = { id: "unknown", ko: "기타", color: "#85858b", shape: "ellipse" };

export function classBySlug(slug: string | undefined | null): ClassMeta | undefined {
  return slug ? BY_SLUG.get(slug) : undefined;
}

/** Class of a graph node, by its Neptune label (or schema name). */
export function classMeta(label: string | undefined | null): ClassMeta | undefined {
  return label ? BY_LABEL.get(label) : undefined;
}

export function domainById(id: DomainId): Domain {
  return DOMAIN_BY_ID.get(id) ?? UNKNOWN_DOMAIN;
}

export function domainOf(label: string | undefined | null): Domain {
  const meta = classMeta(label);
  return (meta && DOMAIN_BY_ID.get(meta.domain)) ?? UNKNOWN_DOMAIN;
}

export function classesIn(domain: DomainId): ClassMeta[] {
  return CLASSES.filter((c) => c.domain === domain);
}

/** Class-level relationships: `(source)-[:TYPE]->(target)` by schema name,
 *  one per rule in `ALL_RELATIONS`. A type can join several class pairs
 *  (OF, AT_TIME). */
export type Relation = readonly [source: string, type: string, target: string];

export const RELATIONS: readonly Relation[] = [
  ["Customer", "HAS_PERSONA", "Persona"],
  ["Customer", "BELONGS_TO", "Cluster"],
  ["Customer", "IN_SEGMENT", "Segment"],
  ["Customer", "IS_MEMBER", "Member"],
  ["Customer", "AGREED_TO", "TermAgreement"],
  ["TermAgreement", "FOR", "Term"],
  ["Customer", "HAS_INDEX", "ConsumptionIndex"],
  ["Customer", "USED_APP", "AppEvent"],
  ["Customer", "ANSWERED", "SurveyResponse"],
  ["Customer", "REFUELED", "FuelTransaction"],
  ["FuelTransaction", "AT", "GasStation"],
  ["GasStation", "IN", "Region"],
  ["FuelTransaction", "OF", "FuelProduct"],
  ["FuelTransaction", "VIA", "PaymentMethod"],
  ["FuelTransaction", "AT_TIME", "TimeSlot"],
  ["FuelTransaction", "USED", "CouponUse"],
  ["CouponUse", "OF", "Coupon"],
  ["Campaign", "HAS_OFFER", "Offer"],
  ["Offer", "ISSUES", "Coupon"],
  ["Campaign", "TARGETS_PERSONA", "Persona"],
  ["Campaign", "TARGETS_CLUSTER", "Cluster"],
  ["Campaign", "TARGETS_SEGMENT", "Segment"],
  ["Campaign", "SENT_VIA", "Channel"],
  ["Coupon", "REDEEMED_AS", "CouponUse"],
  ["GasStation", "PRICED_AT", "FuelPrice"],
  ["GasStation", "SELLS", "FuelProduct"],
  ["Campaign", "SENT_SMS", "CampaignSms"],
  ["CampaignSms", "TO", "Customer"],
  ["Campaign", "AGGREGATED_AS", "CampaignAggregation"],
  ["Region", "OBSERVED_WEATHER", "WeatherObservation"],
  ["WeatherObservation", "AT_TIME", "TimeSlot"],
];

/** Relationships leaving and entering one class (by schema name). */
export function relationsOf(schema: string): { out: Relation[]; in: Relation[] } {
  return {
    out: RELATIONS.filter((r) => r[0] === schema),
    in: RELATIONS.filter((r) => r[2] === schema),
  };
}

/** The domain's graph mark as a small inline glyph — same shape and colour
 *  the graph canvas draws, so a legend, a list and a node read as one thing. */
export const SHAPE_PATHS: Record<DomainShape, string> = {
  "round-rectangle": "M3.5 1h5A2.5 2.5 0 0 1 11 3.5v5A2.5 2.5 0 0 1 8.5 11h-5A2.5 2.5 0 0 1 1 8.5v-5A2.5 2.5 0 0 1 3.5 1Z",
  diamond: "M6 0.5 11.5 6 6 11.5 0.5 6Z",
  hexagon: "M3 1h6l2.6 5L9 11H3L0.4 6Z",
  triangle: "M6 1 11.5 11h-11Z",
  ellipse: "M6 1a5 5 0 1 0 0 10A5 5 0 0 0 6 1Z",
};
