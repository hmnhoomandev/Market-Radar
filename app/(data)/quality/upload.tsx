// "Add data" on the Sources tab, for editors (docs/quality-page-plan.md): send a file, check how its columns were matched
// (an x28 export needs none), see what the load would do and what the AI step will cost, then confirm. Nothing is stored
// in the job tables before the confirmation; the file waits in radar_uploads.

import Link from 'next/link';
import { number } from '../../../lib/format';
import { ASSUMED_COST_PER_TEXT } from '../../../lib/pipeline/enrich';
import type { reviewFile } from '../../../lib/pipeline/upload-review';
import type { Upload } from '../../../lib/pipeline/uploads';
import { csvFields, fieldLabels, requiredFields, type CsvField } from '../../../lib/sources/csv/adapter';
import { FlowSteps } from './flow';
import { SubmitButton } from './submit';
import { cancelUpload, confirmUpload, startUpload, updateUpload } from './upload-actions';
import { PendingRadar } from './waiting';
import s from './quality.module.css';

const money = (value: number) => `$${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;
const fromLabel = { saved: 'The matching saved for this source.', guessed: 'Matched by the column names. Check it.', given: 'The matching you chose.' } as const;

export function AddData({ known, source }: { known: { source: string; name: string }[]; source?: string }) {
  const chosen = known.find(row => row.source === source);
  return <>
    <FlowSteps kind="file" at={1} />
    <section className={`panel ${s.step}`} aria-label="Upload a file">
      <h2>{chosen ? `Upload a new ${chosen.name} file` : 'Choose your file'}</h2>
      <p>JSON, JSON Lines, CSV, TXT (tab or ;) or Excel (.xlsx), up to 20 MB. Nothing is saved until you press Load.</p>
      <form action={startUpload} className={s.review}>
        <div className={s.upload}>
          <label>File <input type="file" name="file" accept=".json,.jsonl,.ndjson,.csv,.tsv,.txt,.xlsx" required /></label>
          <label>Source name <input name="source" pattern="[a-z][a-z0-9_\-]{1,31}" placeholder="e.g. jobsch" list="known-sources" autoComplete="off" defaultValue={chosen?.source} /></label>
          <datalist id="known-sources">{known.map(row => <option key={row.source} value={row.source}>{row.name}</option>)}</datalist>
          <label>Shown as <input name="name" placeholder="optional" maxLength={60} /></label>
          <label className={s.check}><input type="checkbox" name="it_only" /> Holds IT postings only</label>
        </div>
        <div className={s.foot}>
          <span>A source name is not needed for an x28 export. Next: you check what the load would do.</span>
          <SubmitButton className={`button ${s['big-button']}`} busy="Reading the file…">Read the file</SubmitButton>
        </div>
        <PendingRadar title="Reading your file and checking every row" seconds={5} />
      </form>
    </section>
  </>;
}

type Review = Awaited<ReturnType<typeof reviewFile>>;

export function ReviewUpload({ upload, review }: { upload: Upload; review: Review }) {
  const { plan, preview, error } = review;
  const report = preview?.report;
  const fresh = report ? report.new + report.to_check : 0;
  const fetched = upload.format === 'techmap';
  const title = !report ? (fetched ? 'Check the downloaded postings' : `Check ${upload.file_name}`)
    : `${number(report.arrived)} ${report.arrived === 1 ? 'posting' : 'postings'} ${fetched ? 'downloaded' : 'read'}. Look before you load.`;
  const loadable = report ? fresh + report.known + report.linked : 0;
  return <>
    <FlowSteps kind={fetched ? 'techmap' : 'file'} at={2} />
    <section className={`panel ${s.step}`} aria-label="Check">
    <h2>{title}</h2>
    <p>Nothing is stored yet.{plan && ' Change what is wrong and press Update to see the result again.'}</p>
    <form className={s.review}>
      <input type="hidden" name="id" value={upload.id} />
      {plan ? <>
        <input type="hidden" name="delimiter" value={plan.table.delimiter} />
        <p><b>{upload.source}</b> · {number(plan.table.rows.length)} rows · {fromLabel[plan.from]}</p>
        <div className={s.upload}>
          <label>Shown as <input name="name" defaultValue={upload.name} maxLength={60} /></label>
          <label className={s.check}><input type="checkbox" name="it_only" defaultChecked={upload.it_only} /> Holds IT postings only</label>
        </div>
        <div className={s.mapping}>
          {csvFields.map(field => <label key={field}>
            <span>{fieldLabels[field]}{requiredFields.includes(field) && ' *'}</span>
            <select name={`map_${field}`} defaultValue={plan.mapping[field] ?? ''} data-missing={plan.missing.includes(field) || undefined}>
              <option value="">— none —</option>
              {plan.table.headers.map(header => <option key={header} value={header}>{header}</option>)}
            </select>
          </label>)}
        </div>
        {plan.missing.length > 0 && <p className="notice" role="alert">Match a column to: {plan.missing.map(field => fieldLabels[field as CsvField]).join(', ')}.</p>}
      </> : <p><b>{fetched ? 'From TechMap.' : 'An x28 export.'}</b> Its fields are known, so there is nothing to match.</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      {report && <>
        <div className={s.tiles}>
          <div data-tone="ok"><b>{number(fresh)}</b>new jobs</div>
          <div><b>{number(report.known + report.linked)}</b>already in the database</div>
          <div><b>{number(report.invalid)}</b>unreadable</div>
        </div>
        <ul className={s.funnel}>
          <li><span>{fetched ? 'Downloaded' : 'In the file'}</span><span>{number(report.arrived)}</span></li>
          {([['Unreadable', report.invalid], ['Repeated in the download or file', report.repeated], ['Already loaded from this source', report.known],
            ['Same job as in another source', report.linked], ['Not an IT job', report.not_it]] as const).filter(([, count]) => count > 0)
            .map(([label, count]) => <li key={label}><span>− {label}</span><span>{number(count)}</span></li>)}
          <li><span>New jobs{report.to_check > 0 && ` (${number(report.to_check)} of them may repeat another)`}</span><span>{number(fresh)}</span></li>
        </ul>
        <div className={s.preview}>
        <p>{fresh > 0 ? <>After loading, the AI reads them: about {number(fresh)} texts, roughly {money(fresh * ASSUMED_COST_PER_TEXT)}.</> : 'There is nothing new in it.'}</p>
        {report.not_it_sample.length > 0 && <details><summary>Left out as not IT (first {report.not_it_sample.length})</summary><ul>{report.not_it_sample.map(item => <li key={item.id}>{item.title} <small className={s.dim}>{item.reason}</small></li>)}</ul></details>}
        {report.linked_sample.length > 0 && <details><summary>Same job as in another source (first {report.linked_sample.length})</summary><ul>{report.linked_sample.map(item => <li key={item.id}>{item.title} <small className={s.dim}>{item.reason}</small></li>)}</ul></details>}
        {preview!.warnings.length > 0 && <details><summary>{number(preview!.warnings.length)} {preview!.warnings.length === 1 ? "note" : "notes"} about the file</summary><ul>{preview!.warnings.slice(0, 20).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        </div>
      </>}
      <div className={s.foot}>
        <Link className={s.plain} href="/quality">Keep for later</Link>
        <SubmitButton className={s.plain} formAction={cancelUpload} formNoValidate busy="Removing…">{fetched ? 'Discard the download' : 'Cancel'}</SubmitButton>
        {plan && <SubmitButton className="button quiet" formAction={updateUpload} busy="Checking…">Update preview</SubmitButton>}
        <SubmitButton className={`button ${s['big-button']}`} formAction={confirmUpload} busy="Loading…" disabled={loadable === 0}>
          Load {fresh > 0 ? `${number(fresh)} ${fresh === 1 ? 'job' : 'jobs'}` : 'into the database'}</SubmitButton>
      </div>
      <PendingRadar title="Checking and saving" seconds={5} />
    </form>
    </section>
  </>;
}
