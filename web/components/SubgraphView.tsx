'use client';

// A subgraph in the flat shape the search stream returns (`{ id, label,
// props }` nodes and `{ source, target, type }` edges), drawn by the shared
// graph viewer: domain colour and shape, labels on, legend under the canvas.

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import type { CytoscapeGraph } from '@/lib/types';

const HEIGHT = 420;

const CytoscapeView = dynamic(
  () => import('./CytoscapeView').then((m) => m.CytoscapeView),
  {
    ssr: false,
    // Same box as the viewer, so the page does not jump when it arrives.
    loading: () => (
      <div className="w-full rounded-lg border border-ink-700 bg-ink-975" style={{ height: HEIGHT }} />
    ),
  },
);

interface Props {
  nodes: { id: string; label?: string; props?: Record<string, unknown> }[];
  edges: { id?: string; source: string; target: string; type?: string }[];
}

export default function SubgraphView({ nodes, edges }: Props) {
  const graph = useMemo<CytoscapeGraph>(() => ({
    nodes: nodes.map((n) => {
      // Cluster and Segment keep their name in a property called `label`;
      // in node data that key is the class, so the name moves to `name_ko`.
      const own = n.props?.label;
      return {
        data: {
          ...(n.props ?? {}),
          ...(typeof own === 'string' && own ? { name_ko: own } : {}),
          id: n.id,
          label: n.label,
        },
      };
    }),
    edges: edges.map((e, i) => ({
      data: { id: e.id ?? `e-${i}`, source: e.source, target: e.target, type: e.type },
    })),
  }), [nodes, edges]);

  return <CytoscapeView graph={graph} height={HEIGHT} />;
}
