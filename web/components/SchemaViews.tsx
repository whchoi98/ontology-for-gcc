'use client';

// What GET /api/ontology/schema returns, as /meta shows it:
//   ClassTables    every class with its property table
//   RelationTable  every relationship type with the class pairs it joins
// Korean names, domains and the graph marks come from lib/ontology-meta.ts.
// Properties, types, defaults, storage and the class pairs are the API's, so
// nothing about a property is typed into the web.

import { useState } from 'react';
import Link from 'next/link';
import { Search as SearchIcon } from 'lucide-react';
import { DomainGlyph } from '@/components/DomainGlyph';
import { KpiStrip } from '@/components/KpiStrip';
import { DOMAINS, UNKNOWN_DOMAIN, classMeta, classesIn, domainOf, type Domain } from '@/lib/ontology-meta';
import type { FieldStorage, OntologySchema, SchemaClass, SchemaField } from '@/lib/ontology-schema';

/** What the loader does with a property (`storage` of the API). */
const STORAGE: Record<FieldStorage, string> = {
  node: '노드 속성',
  dropped: '노드에 쓰지 않음',
};

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** A count with its unit, or — for a number the API did not send. */
const units = (n: unknown) => (isCount(n) ? `${n.toLocaleString('ko-KR')}개` : '—');

const has = (needle: string, ...texts: (string | null | undefined)[]) =>
  texts.some((t) => t?.toLowerCase().includes(needle));

const DASH = <span className="text-ink-500">—</span>;

function FilterBox({ value, onChange, placeholder, label }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string;
}) {
  return (
    <div className="relative w-full max-w-xs">
      <SearchIcon
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500"
        strokeWidth={1.5}
        aria-hidden
      />
      <input
        className="field pl-9"
        placeholder={placeholder}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// ── Every class with its properties ─────────────────────────────────────

/** The fixed default as text; null when the field has none (it is required,
 *  or a factory computes the value for each record). */
function defaultText(field: SchemaField): string | null {
  if (!('default' in field)) return null;
  if (typeof field.default === 'string') return field.default === '' ? '""' : field.default;
  return JSON.stringify(field.default) ?? null;
}

function ClassCard({ cls, fields }: { cls: SchemaClass; fields: SchemaField[] }) {
  const meta = classMeta(cls.name);
  const title = meta?.ko ?? cls.name;
  const slug = cls.slug ?? meta?.slug;
  const all = cls.fields ?? [];
  const headingId = `schema-class-${cls.name}`;
  // Some classes are looked up by a key no declared property carries
  // (Member by member_id): the loader adds it when it writes the node.
  const idAdded = Boolean(cls.id_prop) && !all.some((f) => f.identifier);

  return (
    <section aria-labelledby={headingId} className="card overflow-hidden">
      <header className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b border-ink-700 px-3 py-2">
        <DomainGlyph domain={domainOf(cls.name)} />
        <h3 id={headingId} className="text-sm font-medium text-ink-100">
          {slug ? (
            <Link
              href={`/objects/${slug}`}
              title={`${title} 객체 탐색`}
              className="transition-colors hover:text-accent-300"
            >
              {title}
            </Link>
          ) : title}
        </h3>
        <span className="tag">{cls.label ?? cls.name}</span>
        {cls.label && cls.label !== cls.name && (
          <span className="font-mono text-2xs text-ink-500">스키마 이름 {cls.name}</span>
        )}
        <span className="ml-auto font-mono text-2xs text-ink-500">
          {fields.length === all.length
            ? `속성 ${units(all.length)}`
            : `속성 ${units(all.length)} 가운데 ${units(fields.length)}`}
        </span>
      </header>

      {/* Fixed widths: the columns line up from one card to the next. Below
          the minimum the card scrolls sideways instead of cutting a name. */}
      <div className="overflow-x-auto">
        <table className="table-plain min-w-[720px] table-fixed">
          <colgroup>
            <col className="w-[32%]" />
            <col className="w-[30%]" />
            <col className="w-[14%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th>속성</th>
              <th>타입</th>
              <th>기본값</th>
              <th>저장</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => {
              const values = f.values ?? [];
              const fixed = defaultText(f);
              return (
                <tr key={f.name} className="align-top">
                  <td>
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono text-xs">{f.name}</span>
                      {f.identifier && <span className="text-2xs text-ink-400">식별자</span>}
                      {f.required && <span className="text-2xs text-ink-400">필수</span>}
                    </span>
                  </td>
                  <td>
                    <span className="font-mono text-xs text-ink-400">{f.type}</span>
                    {values.length > 0 && (
                      <p className="text-2xs leading-4 text-ink-500">
                        허용 값 <span className="font-mono">{values.map(String).join(", ")}</span>
                      </p>
                    )}
                  </td>
                  <td className="break-words font-mono text-xs text-ink-400">{fixed ?? DASH}</td>
                  <td className="text-xs text-ink-400">
                    {f.storage ? STORAGE[f.storage] ?? f.storage : DASH}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(cls.loaded === false || idAdded) && (
        <div className="space-y-1 border-t border-ink-700 px-3 py-2 text-2xs leading-4 text-ink-500">
          {cls.loaded === false && <p>로더의 적재 목록에 없는 클래스여서 저장 방식을 표시하지 않습니다</p>}
          {idAdded && (
            <p>
              식별자 <span className="font-mono">{cls.id_prop}</span>:{" "}
              {cls.loaded ? '선언된 속성이 아니며 로더가 적재할 때 노드에 추가합니다' : '선언된 속성이 아닙니다'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function ClassTables({ schema }: { schema: OntologySchema }) {
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const classes = schema.classes ?? [];
  const byName = new Map(classes.map((c) => [c.name, c]));
  const allFields = classes.flatMap((c) => c.fields ?? []);

  // A class that matches by name keeps every row; otherwise only the
  // properties that match stay, so a property name finds its rows.
  const named = (c: SchemaClass) => has(f, c.name, c.label, c.slug, classMeta(c.name)?.ko);
  const rowsOf = (c: SchemaClass): SchemaField[] => {
    const all = c.fields ?? [];
    return !f || named(c) ? all : all.filter((fd) => has(f, fd.name));
  };

  // The domains of the web, then any class the API names that the web does
  // not know (the contract test keeps that group empty).
  const groups: { domain: Domain; items: SchemaClass[] }[] = DOMAINS.map((d) => ({
    domain: d,
    items: classesIn(d.id).flatMap((m) => byName.get(m.schema) ?? []),
  }));
  groups.push({ domain: UNKNOWN_DOMAIN, items: classes.filter((c) => !classMeta(c.name)) });
  const shown = groups
    .map((g) => ({
      domain: g.domain,
      items: g.items
        .map((cls) => ({ cls, fields: rowsOf(cls) }))
        .filter((it) => !f || it.fields.length > 0 || named(it.cls)),
    }))
    .filter((g) => g.items.length > 0);

  // Counted only when the API sent the key: an older API sends neither.
  const knowsLoaded = classes.some((c) => typeof c.loaded === 'boolean');
  const knowsStorage = allFields.some((fd) => fd.storage !== undefined);

  return (
    <>
      <KpiStrip
        kpis={[
          { label: '클래스', value: units(schema.class_count) },
          { label: '속성', value: units(schema.property_count) },
          {
            label: '로더 적재 목록의 클래스',
            value: knowsLoaded ? units(classes.filter((c) => c.loaded).length) : '—',
          },
          {
            label: '노드에 쓰지 않는 속성',
            value: knowsStorage ? units(allFields.filter((fd) => fd.storage === 'dropped').length) : '—',
          },
        ]}
      />

      <div className="mt-6 flex flex-wrap items-start gap-4">
        <p className="min-w-0 max-w-3xl flex-1 text-sm leading-6 text-ink-400">
          클래스마다 선언된 속성의 타입, 허용 값, 필수 여부, 기본값을 표시합니다.
          저장 열은 로더가 그 속성을 노드에 쓰는지를 나타냅니다.
          문자열, 숫자 같은 단일 값은 값이 있을 때 노드 속성으로 쓰고 목록과 객체는 쓰지 않습니다.
          선언을 읽은 결과이며 Neptune을 조회하지 않습니다.
        </p>
        <FilterBox value={filter} onChange={setFilter} placeholder="클래스 또는 속성 이름" label="클래스와 속성 필터" />
      </div>

      {classes.length === 0 && <p className="notice mt-4">API 응답에 클래스가 없습니다</p>}
      {classes.length > 0 && shown.length === 0 && (
        <p className="mt-4 text-sm text-ink-500">일치하는 클래스나 속성이 없습니다</p>
      )}

      {shown.map(({ domain, items }) => (
        <section key={domain.id} className="mt-4">
          <h2 className="flex h-8 items-center gap-2 text-xs font-normal text-ink-400">
            <DomainGlyph domain={domain} />
            {domain.ko}
            <span className="font-mono text-2xs text-ink-500">{items.length.toLocaleString("ko-KR")}</span>
          </h2>
          <div className="space-y-4">
            {items.map(({ cls, fields }) => <ClassCard key={cls.name} cls={cls} fields={fields} />)}
          </div>
        </section>
      ))}
    </>
  );
}

// ── Every relationship type ─────────────────────────────────────────────

/** One class of a pair. Pairs of a type stack as lines of one height, so the
 *  source and the target of a pair sit on the same line. */
function ClassLine({ name }: { name: string }) {
  return (
    <span className="flex h-6 items-center gap-2 whitespace-nowrap">
      <DomainGlyph domain={domainOf(name)} />
      {classMeta(name)?.ko ?? name}
      <span className="font-mono text-2xs text-ink-500">{name}</span>
    </span>
  );
}

export function RelationTable({ schema }: { schema: OntologySchema }) {
  const [filter, setFilter] = useState('');
  const f = filter.trim().toLowerCase();
  const types = schema.relation_types ?? [];
  const names = (name: string) => [name, classMeta(name)?.ko, classMeta(name)?.label];
  const rows = types.filter(
    (r) => !f || has(f, r.edge, ...r.pairs.flatMap((p) => [...names(p.source), ...names(p.target)])),
  );

  return (
    <>
      <KpiStrip
        kpis={[
          { label: '관계 유형', value: units(schema.relation_type_count) },
          { label: '클래스 간 관계', value: units(schema.relation_count) },
          {
            label: '여러 클래스 쌍을 잇는 관계 유형',
            value: schema.relation_types ? units(types.filter((r) => r.pairs.length > 1).length) : '—',
          },
        ]}
      />

      <div className="mt-6 flex flex-wrap items-start gap-4">
        <p className="min-w-0 max-w-3xl flex-1 text-sm leading-6 text-ink-400">
          관계 유형마다 그 관계를 선언한 출발 클래스와 도착 클래스의 쌍을 표시합니다.
          관계의 방향은 출발 클래스에서 도착 클래스입니다.
          선언을 읽은 결과이며 그래프에 적재된 관계 수가 아닙니다.
        </p>
        <FilterBox value={filter} onChange={setFilter} placeholder="관계 유형 또는 클래스 이름" label="관계 필터" />
      </div>

      {types.length === 0 && <p className="notice mt-4">API 응답에 관계 유형이 없습니다</p>}
      {types.length > 0 && rows.length === 0 && (
        <p className="mt-4 text-sm text-ink-500">일치하는 관계가 없습니다</p>
      )}

      {rows.length > 0 && (
        <div className="card mt-4 overflow-x-auto">
          <table className="table-plain">
            <thead>
              <tr>
                <th>관계 유형</th>
                <th>출발 클래스</th>
                <th>도착 클래스</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.edge} className="align-top">
                  <td>
                    <span className="flex h-6 items-center font-mono text-xs">{r.edge}</span>
                  </td>
                  <td>
                    {r.pairs.map((p) => <ClassLine key={`${p.source}-${p.target}`} name={p.source} />)}
                  </td>
                  <td>
                    {r.pairs.map((p) => <ClassLine key={`${p.source}-${p.target}`} name={p.target} />)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
