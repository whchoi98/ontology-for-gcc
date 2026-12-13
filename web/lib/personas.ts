// The five departments of GS칼텍스 M&M본부 as the web shows them. Ids, Korean
// names and scenario priority mirror `PERSONA_REGISTRY` in
// api/services/persona.py (the SSOT) — `tests/api/test_web_contract.py` fails
// when they drift.

import {
  BarChart3, CreditCard, Fuel, Megaphone, Target, type LucideIcon,
} from "lucide-react";
import type { Persona } from "./types";

export interface PersonaMeta {
  id: Persona;
  label: string;
  icon: LucideIcon;
  /** Scenario letters this department looks at first, in order. */
  priority: readonly string[];
}

export const PERSONAS: readonly PersonaMeta[] = [
  { id: "marketing",  label: "마케팅",       icon: Megaphone,  priority: ["B", "C", "E", "F", "G", "J", "K", "M", "N", "A"] },
  { id: "strategy",   label: "고객전략",     icon: Target,     priority: ["D", "E", "H", "I", "J", "K", "M", "A", "C"] },
  { id: "data-ai",    label: "데이터·AI",    icon: BarChart3,  priority: ["C", "E", "F", "G", "J", "K", "L", "M", "N"] },
  { id: "crm",        label: "CRM·회원사업", icon: CreditCard, priority: ["B", "D", "F", "G", "I", "L", "M"] },
  { id: "retail-ops", label: "리테일영업",   icon: Fuel,       priority: ["C", "H", "L", "N"] },
];

export const PERSONA_IDS: readonly Persona[] = PERSONAS.map((p) => p.id);

const BY_ID: ReadonlyMap<string, PersonaMeta> = new Map(PERSONAS.map((p) => [p.id, p]));

export function personaMeta(id: string | undefined | null): PersonaMeta {
  return (id && BY_ID.get(id)) || PERSONAS[0];
}

export function personaLabel(id: string | undefined | null): string {
  return personaMeta(id).label;
}

/** How many of a department's scenarios the sidebar marks. */
export const TOP_PRIORITY = 3;

/** The first scenarios of a department — the ones the sidebar marks. */
export function topScenarios(id: Persona): readonly string[] {
  return personaMeta(id).priority.slice(0, TOP_PRIORITY);
}
