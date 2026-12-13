"use client";

// The ontology itself as a graph: the classes and the relationships
// data/schemas.py declares between them (mirrored in lib/ontology-meta.ts).
// The classes most others hang off (Customer, Campaign, FuelTransaction) sit
// in the middle; the rest form one ring in domain order, so a domain reads
// as an arc of one colour and shape.

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { CLASSES, RELATIONS, classMeta } from "@/lib/ontology-meta";
import type { CytoscapeGraph } from "@/lib/types";

const CytoscapeView = dynamic(
  () => import("./CytoscapeView").then((m) => m.CytoscapeView),
  { ssr: false },
);

/** A class with this many relationships (in and out) is a hub. */
const HUB_DEGREE = 6;

// Relationships are keyed by schema name, which differs from the Neptune
// label for two classes; the graph is keyed by slug, the id a page links by.
const slugOf = (schema: string) => classMeta(schema)?.slug ?? schema;

const DEGREE = new Map<string, number>();
for (const [source, , target] of RELATIONS) {
  DEGREE.set(source, (DEGREE.get(source) ?? 0) + 1);
  DEGREE.set(target, (DEGREE.get(target) ?? 0) + 1);
}

// Module-level: the same object on every render, so the canvas is built once.
const GRAPH: CytoscapeGraph = {
  nodes: CLASSES.map((c) => ({
    data: { id: c.slug, label: c.label, name_ko: c.ko, _ring: (DEGREE.get(c.schema) ?? 0) >= HUB_DEGREE ? 2 : 1 },
  })),
  edges: RELATIONS.map(([source, type, target]) => ({
    data: { id: `${source}-${type}-${target}`, source: slugOf(source), target: slugOf(target), type },
  })),
};

interface Props {
  /** Slug of the class to mark as the one in view. */
  selected?: string | null;
  onSelect?: (slug: string) => void;
  /** Tap opens the class in the object explorer instead of selecting it. */
  linkToObjects?: boolean;
  height?: number | string;
}

export function SchemaGraph({ selected, onSelect, linkToObjects = false, height = 560 }: Props) {
  const router = useRouter();
  return (
    <CytoscapeView
      graph={GRAPH}
      anchorIds={selected ? [selected] : undefined}
      onNodeTap={(slug) => {
        if (linkToObjects) router.push(`/objects/${slug}`);
        else onSelect?.(slug);
      }}
      height={height}
      detail={false}
      legendBy="domain"
      hint={linkToObjects ? "클래스를 누르면 객체 목록으로 이동합니다" : "클래스를 누르면 관계를 표시합니다"}
    />
  );
}
