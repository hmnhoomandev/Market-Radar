import { NextResponse, type NextRequest } from 'next/server';
import { EMBED_HEADER } from './lib/embed';

/**
 * Pages asked for with `?embed=1` (AI Radar's Tour frame, docs/radar-plan.md E11) tell the layout to leave out
 * the menu: the parameter becomes a request header. It only hides parts of the page, so it needs no check.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(EMBED_HEADER, '1');
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not the API, Next's own files or files with an extension.
  matcher: [{ source: '/((?!api|_next|.*\\..*).*)', has: [{ type: 'query', key: 'embed', value: '1' }] }],
};
