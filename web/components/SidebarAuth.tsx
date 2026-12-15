'use client';

// Sidebar footer: who is signed in. The gcc_id_token cookie is HttpOnly, so the
// page asks GET /api/auth/whoami. Signed out, the answer also says how the API
// treats requests (`mode`) and whether there is a login page to go to
// (`login`); the login button is shown only when there is one.

import { useEffect, useState } from 'react';
import { LogIn, LogOut, User as UserIcon } from 'lucide-react';

import { apiGet, apiUrl } from '@/lib/api-client';
import { useLatestRequest } from '@/lib/use-latest-request';

type Whoami =
  | { authenticated: true; email?: string; sub?: string; username?: string }
  | { authenticated: false; mode?: 'demo_public' | 'cognito'; login?: boolean };

type State = { me: Whoami } | { failed: true } | null;

export function SidebarAuth() {
  const begin = useLatestRequest();
  const [state, setState] = useState<State>(null);

  useEffect(() => {
    const isLatest = begin();
    apiGet<Whoami>('/auth/whoami')
      .then((me) => { if (isLatest()) setState({ me }); })
      .catch(() => { if (isLatest()) setState({ failed: true }); });
  }, [begin]);

  if (!state) {
    return <div className="border-t border-ink-700 px-5 py-3 text-xs text-ink-500">세션 확인 중</div>;
  }
  if ('failed' in state) {
    return <div className="border-t border-ink-700 px-5 py-3 text-xs text-ink-500">세션을 확인하지 못했습니다</div>;
  }

  const { me } = state;
  if (!me.authenticated) {
    const demo = me.mode === 'demo_public';
    return (
      <div className="space-y-2 border-t border-ink-700 p-3">
        {(demo || !me.login) && (
          <div className="px-2">
            <div className="text-xs text-ink-100">{demo ? '공개 데모 모드' : '로그인 설정 없음'}</div>
            <div className="text-2xs leading-4 text-ink-500">
              {demo ? '로그인 없이 사용합니다' : 'API에 사용자 풀이 설정되지 않았습니다'}
            </div>
          </div>
        )}
        {me.login && (
          <a href={apiUrl('/auth/login')} className="btn btn-secondary btn-sm w-full">
            <LogIn strokeWidth={1.5} />
            로그인
          </a>
        )}
      </div>
    );
  }

  const label = me.email || me.username || me.sub || '로그인한 사용자';
  return (
    <div className="space-y-2 border-t border-ink-700 p-3">
      <div className="flex min-w-0 items-center gap-2 px-2">
        <UserIcon className="h-4 w-4 shrink-0 text-ink-500" strokeWidth={1.5} />
        <div className="min-w-0 flex-1">
          <div className="text-2xs leading-4 text-ink-500">로그인됨</div>
          <div className="truncate text-xs text-ink-100" title={label}>{label}</div>
        </div>
      </div>
      <a href={apiUrl('/auth/logout')} className="btn btn-secondary btn-sm w-full">
        <LogOut strokeWidth={1.5} />
        로그아웃
      </a>
    </div>
  );
}
