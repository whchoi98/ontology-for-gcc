// /ops/architecture: what is deployed and how a request moves through it.
// The map and its copy are data (lib/architecture-flow.ts); the values on the
// nodes come from GET /api/ops/resources.

import { ArchitectureView } from '@/components/ArchitectureFlow';
import { PageHeader } from '@/components/PageHeader';

export default function ArchitecturePage() {
  return (
    <div className="flex min-h-full flex-col">
      <PageHeader title="아키텍처와 동작 방식" meta="배포 구성, 요청과 적재의 흐름" />
      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <ArchitectureView />
      </div>
    </div>
  );
}
