'use client';

/** Inline department picker — a row of five buttons. Used where the global
 *  PersonaSwitch is not on screen (the chrome-less `/cally` popup). The
 *  departments come from lib/personas.ts. */

import { PERSONAS } from '@/lib/personas';

export default function PersonaSwitchGcc({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="부서">
      {PERSONAS.map((p) => {
        const active = value === p.id;
        const Icon = p.icon;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(p.id)}
            className={[
              'h-8 px-2.5 rounded-md border text-xs flex items-center gap-1.5 transition-colors',
              active
                ? 'border-ink-600 bg-ink-800 text-ink-100 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
                : 'border-transparent text-ink-400 hover:bg-ink-800 hover:text-ink-100',
            ].join(' ')}
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-accent-300' : 'text-ink-500'}`} strokeWidth={1.5} />
            <span>{p.label}</span>
          </button>
        );
      })}
    </div>
  );
}
