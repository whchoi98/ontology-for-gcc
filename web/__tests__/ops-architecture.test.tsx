// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { InfraStatus } from '@/lib/api-client';
import { EDGES, NODES } from '@/lib/architecture-flow';

const opsResources = vi.fn<() => Promise<InfraStatus>>();
vi.mock('@/lib/api-client', () => ({ opsResources: () => opsResources() }));

import { ArchitectureView } from '@/components/ArchitectureFlow';

const STATUS: InfraStatus = {
  checked_at: '2026-12-15T00:39:33+00:00',
  cache_ttl_s: 30,
  compute: {
    services: [
      { name: 'ontology-gcc-dev-api', desired: 2, running: 2 },
      { name: 'ontology-gcc-dev-web', desired: 2, running: 2 },
    ],
  },
  graph: { status: 'available' },
  search: { status: 'ACTIVE', doc_count: 1054 },
  edge: { status: 'Deployed', aliases: [] },
  auth: { mode: 'demo_public', error: 'not_configured' },
  storage: { buckets: [] },
  ai: {
    chat_model: 'global.anthropic.claude-sonnet-5-5', chat_effort: 'low', embed_model: 'global.cohere.embed-v4:0',
    rerank: false, guardrail: true, guardrail_version: 'DRAFT', knowledge_base: false, memory: false, compute: 'local',
  },
};

let host: HTMLDivElement;
let root: Root;

const stateOf = (selector: string) => host.querySelector(selector)?.getAttribute('data-state');
const button = (text: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().endsWith(text));
  if (!found) throw new Error(`no button ${text}`);
  return found;
};
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };
const key = async (name: string) => {
  await act(async () => { button('처음부터 재생').dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); });
};

async function render() {
  await act(async () => { root.render(<ArchitectureView />); });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  opsResources.mockReset();
  opsResources.mockResolvedValue(STATUS);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

describe('/ops/architecture', () => {
  it('draws every node and line, with the request flow lit', async () => {
    await render();
    expect(host.querySelectorAll('[data-node]').length).toBe(NODES.length);
    expect(host.querySelectorAll('[data-edge]').length).toBe(EDGES.length);
    expect(button('요청 경로').getAttribute('aria-pressed')).toBe('true');
    expect(stateOf('[data-node="browser"]')).toBe('on');
    expect(stateOf('[data-node="loader"]')).toBe('dim');
    expect(host.querySelector('[data-caption]')?.textContent).toContain('흐름 전체, 5단계');
  });

  it('puts what the API reports on the nodes', async () => {
    await render();
    expect(host.querySelector('[data-node="api"]')?.textContent).toContain('태스크 2 / 2');
    expect(host.querySelector('[data-node="cognito"]')?.textContent).toContain('공개 데모 모드');
    expect(host.querySelector('[data-node="chat"]')?.textContent).toContain('claude-sonnet-5-5');
  });

  it('shows one step: its line moves, the rest is dimmed', async () => {
    await render();
    await click(button('Lambda@Edge가 로그인 쿠키를 확인합니다'));
    expect(stateOf('[data-edge="cloudfront-edge"]')).toBe('fwd');
    expect(stateOf('[data-node="alb"]')).toBe('dim');
    expect(host.querySelector('[data-caption]')?.textContent).toContain('2 / 5');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('/api/auth/*, /healthz');
  });

  it('moves between steps with the arrow keys and leaves with Escape', async () => {
    await render();
    await key('ArrowRight');
    expect(stateOf('[data-edge="browser-cloudfront"]')).toBe('fwd');
    await key('ArrowRight');
    expect(stateOf('[data-edge="cloudfront-edge"]')).toBe('fwd');
    await key('ArrowLeft');
    expect(stateOf('[data-edge="browser-cloudfront"]')).toBe('fwd');
    await key('Escape');
    expect(stateOf('[data-edge="browser-cloudfront"]')).toBe('on');
  });

  it('opens a component and the flows it takes part in', async () => {
    await render();
    await click(host.querySelector('[data-node="loader"]')!);
    const detail = host.querySelector('[role="status"]')!;
    expect(detail.textContent).toContain('적재 태스크');
    expect(detail.textContent).toContain('data/loader/cypher_bulk.py');
    expect(stateOf('[data-node="s3"]')).toBe('on');
    expect(stateOf('[data-node="api"]')).toBe('dim');
    await click([...detail.querySelectorAll('button')].find((b) => b.textContent === '데이터 적재')!);
    expect(button('데이터 적재').getAttribute('aria-pressed')).toBe('true');
    expect(stateOf('[data-node="api"]')).toBe('dim');
    expect(stateOf('[data-node="kma"]')).toBe('on');
  });

  it('plays a flow one step at a time and stops on the last one', async () => {
    vi.useFakeTimers();
    try {
      await render();
      await click(button('처음부터 재생'));
      expect(host.querySelector('[data-caption]')?.textContent).toContain('1 / 5');
      for (let i = 2; i <= 5; i += 1) {
        await act(async () => { vi.advanceTimersByTime(3200); });
        expect(host.querySelector('[data-caption]')?.textContent).toContain(`${i} / 5`);
      }
      // On the last step the control is "play" again.
      expect(button('처음부터 재생')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws the map without the status and says so', async () => {
    opsResources.mockRejectedValue(new Error('request failed (503)'));
    await render();
    expect(host.querySelectorAll('[data-node]').length).toBe(NODES.length);
    expect(host.textContent).toContain('자원 상태를 불러오지 못해 지도에는 구성만 표시합니다');
    expect(host.querySelector('[data-node="api"]')?.textContent).not.toContain('태스크');
  });
});
