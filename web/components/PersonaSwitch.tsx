'use client';

// Global persona switch, top-right of every page (floated over the page
// header by LayoutShell). The five departments come from lib/personas.ts —
// no API call.

import { useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useActivePersona } from '@/lib/persona-context';
import { PERSONAS, personaMeta } from '@/lib/personas';

export function PersonaSwitch() {
  const { active, setActive } = useActivePersona();
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  const current = personaMeta(active);
  const CurrentIcon = current.icon;

  // Close when focus leaves the widget (outside click, Tab away).
  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!popRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
  };

  return (
    <div
      className="relative"
      ref={popRef}
      onBlur={handleBlur}
      onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`부서 선택, 현재 ${current.label}`}
        className="btn btn-secondary btn-sm"
      >
        <CurrentIcon strokeWidth={1.5} />
        <span className="max-w-36 truncate">{current.label}</span>
        <ChevronDown strokeWidth={1.5} className={`text-ink-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="pop-in absolute right-0 top-full mt-2 w-64 p-1 rounded-lg border border-ink-700 bg-ink-900 shadow-[0_8px_24px_rgb(0_0_0/0.4)] z-50">
          {PERSONAS.map((p) => {
            const isActive = active === p.id;
            const Icon = p.icon;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => { setActive(p.id); setOpen(false); }}
                className={[
                  'w-full h-8 px-2 rounded-md text-left text-sm flex items-center gap-2 transition-colors',
                  isActive ? 'bg-ink-800 text-ink-100' : 'text-ink-400 hover:bg-ink-800 hover:text-ink-100',
                ].join(' ')}
              >
                <Icon className="w-4 h-4 shrink-0 text-ink-500" strokeWidth={1.5} />
                <span className="flex-1 truncate">{p.label}</span>
                <span className="shrink-0 font-mono text-2xs text-ink-500">{p.priority.slice(0, 3).join(' ')}</span>
                {isActive && <Check className="w-4 h-4 shrink-0 text-accent-300" strokeWidth={1.5} aria-label="선택됨" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
