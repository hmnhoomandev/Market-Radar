import Link from 'next/link';
import Shell from '../../shell';
import { isEditor } from '../../../lib/access';
import { studioData } from '../../../lib/records';

export const dynamic = 'force-dynamic';

export default async function Intake() {
  const data = await isEditor() ? await studioData() : null;
  return <Shell path="/studio"><div className="hero"><div><p className="eyebrow">DATABASE 01</p><h1>Source intake<span>.</span></h1><p>Original files, mapping, transcripts and validation.</p></div></div>
    {data ? <section className="panel"><h2>Recent intakes</h2><p>Open a run to inspect its working rows, correct a mapping or download the original.</p><div className="table-scroll"><table><thead><tr><th>File</th><th>Source</th><th>Status</th></tr></thead><tbody>{data.runs.map(run => <tr key={run.id}><td><Link href={'/studio?run=' + run.id}>{run.filename}</Link></td><td>{data.sources.find(s => s.id === run.source_id)?.label}</td><td>{run.status}</td></tr>)}</tbody></table></div><Link className="text-link" href="/studio#import">Open import wizard</Link></section>
    : <section className="panel"><p>Original files and live import history are private. This example shows the intake workflow with a fictional source.</p><div className="table-scroll"><table><thead><tr><th>Example file</th><th>Format</th><th>Review step</th></tr></thead><tbody><tr><td>Fictional Swiss vacancies</td><td>JSON</td><td>Review mapped fields</td></tr><tr><td>Example vacancy workbook</td><td>XLSX</td><td>Resolve validation warnings</td></tr><tr><td>Sample job document</td><td>PDF</td><td>Review extracted text</td></tr></tbody></table></div><Link className="text-link" href="/studio">Open Data Studio to sign in</Link></section>}
  </Shell>;
}
