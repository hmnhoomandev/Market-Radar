export function feedEnabled() {
  return Boolean(process.env.AUTHORIZED_FEED_ORIGINS?.trim());
}

export async function fetchStructuredFeed(address: string) {
  const url = new URL(address);
  const allowed = (process.env.AUTHORIZED_FEED_ORIGINS ?? '').split(',').map(value => value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || !allowed.includes(url.origin)) throw new Error('Choose a feed URL from an administrator-authorised HTTPS origin.');
  const extension = url.pathname.split('.').at(-1)?.toLowerCase() ?? '';
  if (!['csv','tsv','xlsx','json','jsonl'].includes(extension)) throw new Error('Choose an authorised URL ending in CSV, TSV, XLSX, JSON or JSONL.');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error('The source returned an unsuccessful response.');
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4_000_000) throw new Error('Files must be 4 MB or smaller.');
      chunks.push(new Uint8Array(value));
    }
  } finally { await reader.cancel(); }
  return new File(chunks, 'structured-feed.' + extension);
}
