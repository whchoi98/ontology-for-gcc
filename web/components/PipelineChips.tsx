// The phases a scenario stream has passed, in order. One quiet chip per
// phase; the order is the information, so the chips carry no colour. While
// the run is in flight a last chip with a live dot says so.

import type { PhaseChip } from '@/lib/phases';

export default function PipelineChips({
  phases, loading, className = '',
}: { phases: PhaseChip[]; loading: boolean; className?: string }) {
  if (phases.length === 0 && !loading) return null;
  return (
    <ol className={`flex flex-wrap items-center gap-2 ${className}`.trim()} aria-label="진행 단계">
      {phases.map((p, i) => (
        <li key={`${p.name}-${i}`} className="tag">{p.label}</li>
      ))}
      {loading && (
        <li className="tag text-ink-100" aria-live="polite">
          <span className="live-dot" />
          처리 중
        </li>
      )}
    </ol>
  );
}
