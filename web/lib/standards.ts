// Standard codes the forms offer as choices. Values mirror
// ontology/standards/opinet_codes.yaml (`sido`, `fuel_grade`, `gass_trdm`) —
// `tests/api/test_web_contract.py` fails when they drift. A form that offers
// these as a select cannot send a value the graph does not have.

/** The 17 시도, by the short name Neptune stores in `sido_nm`. */
export const SIDO: readonly string[] = [
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기',
  '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
];

export interface FuelGrade {
  /** `fuel_grade` as FuelTransaction and FuelProduct store it. */
  value: string;
  label: string;
}

export const FUEL_GRADES: readonly FuelGrade[] = [
  { value: 'premium',  label: '고급휘발유' },
  { value: 'regular',  label: '보통휘발유' },
  { value: 'diesel',   label: '경유' },
  { value: 'kerosene', label: '실내등유' },
  { value: 'lpg',      label: 'LPG' },
];

const GRADE_LABEL: ReadonlyMap<string, string> = new Map(FUEL_GRADES.map((g) => [g.value, g.label]));

/** Korean name of a fuel grade; the raw value when it is not a known grade. */
export function fuelGradeLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return GRADE_LABEL.get(value) ?? value;
}

/** Station brands (`gass_trdm`), by the brand code GasStation stores. */
export const BRANDS: readonly { value: string; label: string }[] = [
  { value: 'GSC',   label: 'GS칼텍스' },
  { value: 'SK',    label: 'SK에너지' },
  { value: 'HD',    label: 'HD현대오일뱅크' },
  { value: 'SOIL',  label: 'S-OIL' },
  { value: 'NHJN',  label: '농협주유소' },
  { value: 'ALK',   label: '알뜰주유소' },
  { value: 'OTHER', label: '기타' },
];

const BRAND_LABEL: ReadonlyMap<string, string> = new Map(BRANDS.map((b) => [b.value, b.label]));

export function brandLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return BRAND_LABEL.get(value) ?? value;
}
