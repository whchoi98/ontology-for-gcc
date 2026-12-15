// Ops console overview: one compact panel per area, each linking to its
// detail page under /ops/<area>. The panels read GET /api/ops/live/*
// (ingest, eval, guardrail, memory, trace); the guardrail and trace panels
// poll.

import Link from 'next/link';
import EvalPanel from '@/components/EvalPanel';
import GuardrailPanel from '@/components/GuardrailPanel';
import IngestPanel from '@/components/IngestPanel';
import MemoryPanel from '@/components/MemoryPanel';
import { PageHeader } from '@/components/PageHeader';
import TracePanel from '@/components/TracePanel';

export default function OpsPage() {
  return (
    <div className="flex min-h-full flex-col">
      <PageHeader title="운영 콘솔" meta="적재, 평가, 가드레일, 메모리, 도구 호출" />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          API가 지금 돌려주는 운영 값을 영역별로 요약합니다. 가드레일과 도구 호출 기록은 이 화면이 열려 있는
          동안 몇 초마다 다시 읽습니다. 배포 구성과 요청의 흐름은{' '}
          <Link href="/ops/architecture" className="text-accent-300 transition-colors hover:text-accent-200">
            아키텍처와 동작 방식
          </Link>
          , AWS 자원의 상태는{' '}
          <Link href="/ops/resources" className="text-accent-300 transition-colors hover:text-accent-200">
            인프라 자원 상태
          </Link>
          , 그래프와 검색 인덱스에 들어 있는 내용은{' '}
          <Link href="/ops/stores" className="text-accent-300 transition-colors hover:text-accent-200">
            데이터 저장소
          </Link>
          에서 봅니다.
        </p>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <IngestPanel />
          <EvalPanel />
          <GuardrailPanel />
          <MemoryPanel />
          <div className="md:col-span-2">
            <TracePanel />
          </div>
        </div>
      </div>
    </div>
  );
}
