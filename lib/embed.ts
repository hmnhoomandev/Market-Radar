// AI Radar's Tour (docs/radar-plan.md E11) shows the site's own pages in a frame. A page asked for with `?embed=1`
// is drawn without the menu, the page head and the AI Radar button: proxy.ts turns the parameter into a request
// header that the layout reads. No server imports: the AI Radar page builds the frame's addresses with it.

export const EMBED_PARAM = 'embed';
export const EMBED_HEADER = 'x-market-radar-embed';

/** The address of a page of this site as the Tour's frame loads it: with `embed=1`, the anchor kept at the end. */
export function embedHref(href: string) {
  const url = new URL(href, 'http://site.local');
  url.searchParams.set(EMBED_PARAM, '1');
  return url.pathname + url.search + url.hash;
}
