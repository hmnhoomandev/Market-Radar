import Link from 'next/link';
import Shell from '../shell';
import { staffSession } from '../../lib/access';
import { digestList, digestPreview, type Digest } from '../../lib/digests';
import { publishedPostings } from '../../lib/records';
import { distinct, many, one, url, type Query } from '../../lib/analytics';
import type { Posting } from '../../lib/market';
import { saveDigest } from './actions';

function Settings({ digest, rows }: { digest?: Digest; rows: Posting[] }) {
  const selection = digest?.selection ?? {};
  return <form action={saveDigest} className="source-form"><input type="hidden" name="id" value={digest?.id ?? ''} />
    <div className="field-grid"><label>Digest name<input name="label" defaultValue={digest?.label} required /></label>
      <label>Frequency<select name="frequency" defaultValue={digest?.frequency ?? 'weekly'}><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
      <label>Timezone<input name="timezone" defaultValue={digest?.timezone ?? 'Europe/Zurich'} required /></label>
      {Object.entries({ role: distinct(rows.map(row => row.role)), skill: distinct(rows.flatMap(row => row.skills.map(skill => skill.name))), source: distinct(rows.map(row => row.source)) }).map(([field, options]) => <label key={field}>{field}<select name={field} defaultValue={one(selection,field)}><option value="">Any</option>{options.map(option => <option key={option}>{option}</option>)}</select></label>)}
    </div>
    <fieldset><legend>Topics</legend><div className="checks">{['Roles','Skills','Sources'].map(topic => <label key={topic}><input type="checkbox" name="topics" value={topic} defaultChecked={digest ? many(selection,'topics').includes(topic) : true} /> {topic}</label>)}</div></fieldset>
    <button name="action" value="save">Save digest settings</button>
  </form>;
}

export default async function Digests({ searchParams }: { searchParams: Promise<Query> }) {
  const staff = await staffSession();
  const query = await searchParams;
  const { digests, deliveries } = staff ? await digestList(staff.id === 'local' ? null : staff.id) : { digests: [], deliveries: [] };
  const rows = await publishedPostings('demo');
  const digest = digests.find(item => item.id === one(query, 'id'));
  const from = '2026-11-01', to = '2026-11-30';
  const selection = { ...digest?.selection, from, to, dataset: 'demo' };
  const preview = digestPreview(rows, selection);
  const topics = digest ? many(digest.selection,'topics') : ['Roles','Skills','Sources'];
  return <Shell path="/digests"><div className="hero"><div><h1>Email digests<span>.</span></h1><p>Preview a summary of observed demand and configure recurring topics.</p></div></div>
    {one(query,'error') && <p className="notice" role="alert">Check the settings and use an IANA timezone such as Europe/Zurich.</p>}
    <p className="notice">Preview and delivery use synthetic data. {staff && process.env.RESEND_API_KEY && (process.env.DIGEST_APPROVED_RECIPIENT || process.env.DIGEST_APPROVED_RECIPIENTS) ? 'A delivery provider is configured.' : 'Live delivery is unconfigured.'}</p>
    <section className="panel"><h2>{digest?.label ?? 'Monthly market summary'}</h2><p>{from} through {to} · Synthetic dataset</p><p><strong>{preview.count} distinct new postings</strong> match this digest.</p>
      <div className="group-grid">{topics.includes('Roles') && preview.roles.map(([name,count]) => <Link key={name} href={url('/roles',selection,{role:name})}>{name}<span>{count}</span></Link>)}</div>
      {topics.includes('Skills') && <p>Top required skills {preview.skills.map(([name,count]) => `${name} (${count})`).join(', ') || 'Unavailable'}</p>}
      {topics.includes('Sources') && <p>Sources {preview.sources.map(([name,count]) => `${name} (${count})`).join(', ') || 'Unavailable'}</p>}
      <div className="actions"><Link href={url('/roles',selection)}>Open matching postings</Link></div>
    </section>
    {!staff && <p><Link className="text-link" href="/studio">Staff sign-in for personal digest settings</Link></p>}
    {staff && <section className="panel"><h2>Digest settings</h2><div className="group-grid">{digests.map(item => <Link key={item.id} href={'/digests?id=' + item.id}>{item.label}<span>{item.paused ? 'Paused' : item.frequency}</span></Link>)}</div>
      <details open={!digest}><summary>Create digest</summary><Settings rows={rows} /></details>
      {digest && <><Settings rows={rows} digest={digest} /><form action={saveDigest} className="actions"><input type="hidden" name="id" value={digest.id} /><button name="action" value={digest.paused ? 'resume' : 'pause'}>{digest.paused ? 'Resume' : 'Pause / unsubscribe'}</button><button name="action" value="test">Generate local test delivery</button></form>
        <h3>Delivery history</h3>{deliveries.filter(item => item.digest_id === digest.id).map(item => <p key={item.period}>{item.period} · {item.status}</p>)}</>}
    </section>}
  </Shell>;
}
