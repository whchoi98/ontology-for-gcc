'use client';

// The written summary of a scenario run: markdown as it streams in, the
// department it was written for, the classes it read, and MD / PDF export.
// Every scenario page ends with one.

import { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { MarkdownView } from './MarkdownView';

type Props = {
  title: string;
  scenarioCode?: string;
  personaLabel?: string;
  /** What the summary read, as `kind:Class` — `real:FuelTransaction`,
   *  `synthetic:Customer`, `external:WeatherObservation`. */
  sources?: string[];
  summary?: string;
  loading?: boolean;
  /** The run was stopped: what arrived is shown and marked as partial. */
  stopped?: boolean;
  filenameBase?: string;
};

const KIND: Record<string, string> = { real: '실 데이터', synthetic: '합성', external: '외부' };

/** `['real:A', 'real:B', 'external:C']` → `실 데이터 A, B · 외부 C`. */
function sourceLine(sources: string[]): string {
  const groups = new Map<string, string[]>();
  for (const s of sources) {
    const i = s.indexOf(':');
    const kind = i > 0 ? s.slice(0, i) : s;
    const name = i > 0 ? s.slice(i + 1) : '';
    const list = groups.get(kind) ?? [];
    if (name) list.push(name);
    groups.set(kind, list);
  }
  return [...groups.entries()]
    .map(([kind, names]) => `${KIND[kind] ?? kind}${names.length ? ` ${names.join(', ')}` : ''}`)
    .join(' · ');
}

const BRAND = '#0067b1';

export default function InsightReport({
  title, scenarioCode, personaLabel, sources = [],
  summary, loading, stopped, filenameBase = 'insight',
}: Props) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const from = sourceLine(sources);

  function downloadMarkdown() {
    if (!summary) return;
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const md = [
      `# ${title} 요약`,
      '',
      `- 시나리오: ${scenarioCode ?? '—'}`,
      `- 부서: ${personaLabel ?? '—'}`,
      `- 출처: ${from || '—'}`,
      `- 생성: ${stamp}`,
      '',
      '---',
      '',
      summary,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenameBase}-${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadPdf() {
    if (!summary || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      const { exportToPdf } = await import('@/lib/pdf-export');
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
      // One PDF section per `## ` heading; text before the first heading is
      // the opening section.
      const sections = summary
        .split(/^##\s+/m)
        .map((part, i) => {
          const text = part.trim();
          if (!text) return null;
          if (i === 0) return { badge: '1', title: '요약', body: text, accentColor: BRAND };
          const nl = text.indexOf('\n');
          return {
            badge: String(i + 1),
            title: nl >= 0 ? text.slice(0, nl).trim() : text,
            body: nl >= 0 ? text.slice(nl + 1).trim() : '',
            accentColor: BRAND,
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      await exportToPdf({
        title: `${title} 요약`,
        meta: [personaLabel, from, `생성 ${stamp}`].filter(Boolean).join(' · '),
        sections,
        footer: `Ontology GCC · ${title} · ${stamp}`,
        filename: `${filenameBase}-${Date.now()}`,
      });
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="card p-5" aria-label={`${title} 요약`}>
      <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-sm font-medium text-ink-100">요약</h2>
        {personaLabel && <span className="text-xs text-ink-400">{personaLabel} 관점</span>}
        {from && <span className="min-w-0 truncate font-mono text-2xs text-ink-500" title={from}>{from}</span>}
        {summary && !loading && (
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={downloadMarkdown} className="btn btn-secondary btn-sm">
              <FileText strokeWidth={1.5} />
              MD
            </button>
            <button type="button" onClick={downloadPdf} disabled={exporting} className="btn btn-secondary btn-sm">
              <Download strokeWidth={1.5} />
              {exporting ? 'PDF 만드는 중' : 'PDF'}
            </button>
          </div>
        )}
      </div>

      {summary ? (
        <MarkdownView text={summary} />
      ) : loading ? (
        <p className="flex items-center gap-2 text-sm text-ink-400">
          <span className="live-dot" />
          요약을 작성하고 있습니다
        </p>
      ) : (
        <p className="text-sm text-ink-500">
          {stopped ? '요약이 작성되기 전에 중단했습니다' : '실행하면 요약이 여기에 표시됩니다'}
        </p>
      )}

      {summary && stopped && (
        <p className="notice mt-3">중단한 시점까지 작성된 내용입니다</p>
      )}
      {exportError && (
        <p className="notice notice-bad mt-3">PDF를 만들지 못했습니다. MD로 내려받을 수 있습니다</p>
      )}
    </section>
  );
}
