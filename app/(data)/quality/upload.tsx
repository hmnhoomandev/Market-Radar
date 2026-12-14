// "Add data" on the sources page, for editors (docs/data-pipeline-plan.md §10, step 8): send a CSV file, check how its
// columns were matched, see what the load would do and what the AI step will cost, then confirm. Nothing is stored in the
// job tables before the confirmation; the file waits in radar_uploads.

import Link from 'next/link';
import { Panel } from '../../components/panel';
import { number } from '../../../lib/format';
import { ASSUMED_COST_PER_TEXT } from '../../../lib/pipeline/enrich';
import type { reviewUpload } from '../../../lib/pipeline/csv-ingest';
import type { Upload } from '../../../lib/pipeline/uploads';
import { csvFields, fieldLabels, requiredFields, type CsvField } from '../../../lib/sources/csv/adapter';
import { cancelUpload, confirmUpload, startUpload, updateUpload } from './upload-actions';
import s from './quality.module.css';

const money = (value: number) => `$${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;
const fromLabel = { saved: 'The matching saved for this source.', guessed: 'Matched by the column names. Check it.', given: 'The matching you chose.' } as const;

export function AddData({ known, source }: { known: { source: string; name: string }[]; source?: string }) {
  const chosen = known.find(row => row.source === source);
  return <Panel id="add" title={chosen ? `Upload a new ${chosen.name} file` : 'Upload a file'} tools={<Link href="/quality">Close</Link>} info="Send a CSV file from a provider. You check the column matching and the preview before anything is stored. The matching is saved for the source, so its next file loads without questions.">
    <form action={startUpload} className={s.upload}>
      <label>Source <input name="source" required pattern="[a-z][a-z0-9_\-]{1,31}" placeholder="e.g. jobsch" list="known-sources" autoComplete="off" defaultValue={chosen?.source} /></label>
      <datalist id="known-sources">{known.map(row => <option key={row.source} value={row.source}>{row.name}</option>)}</datalist>
      <label>Shown as <input name="name" placeholder="optional" maxLength={60} /></label>
      <label className={s.check}><input type="checkbox" name="it_only" /> Holds IT postings only</label>
      <label>CSV file <input type="file" name="file" accept=".csv,.tsv,.txt,text/csv" required /></label>
      <button className="button" type="submit">Read the file</button>
      <small className={s.dim}>Up to 20 MB, comma, semicolon or tab separated. The first row names the columns.</small>
    </form>
  </Panel>;
}

type Review = Awaited<ReturnType<typeof reviewUpload>>;

export function ReviewUpload({ upload, review }: { upload: Upload; review: Review }) {
  const { plan, preview, error } = review;
  const report = preview?.report;
  const fresh = report ? report.new + report.to_check : 0;
  return <Panel title={`Check ${upload.file_name}`} info="Nothing is stored yet. Change the matching or the options, press Update to see the result, and Load when it looks right.">
    <form className={s.review} id="add">
      <input type="hidden" name="id" value={upload.id} />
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
      {error && <p className="notice" role="alert">{error}</p>}
      {report && <div className={s.preview}>
        <p><b>{number(report.arrived)}</b> records · <b>{number(report.invalid)}</b> unusable · <b>{number(report.repeated)}</b> repeated in the file · <b>{number(report.known)}</b> already known · <b>{number(report.linked)}</b> same job from another source · <b>{number(report.not_it)}</b> not IT · <b>{number(report.to_check)}</b> to check</p>
        <p>Would add <b>{number(fresh)}</b> new jobs. {fresh > 0 && <>The AI reads them in the next run: about {number(fresh)} texts, roughly {money(fresh * ASSUMED_COST_PER_TEXT)}.</>}</p>
        {report.not_it_sample.length > 0 && <details><summary>Left out as not IT (first {report.not_it_sample.length})</summary><ul>{report.not_it_sample.map(item => <li key={item.id}>{item.title} <small className={s.dim}>{item.reason}</small></li>)}</ul></details>}
        {report.linked_sample.length > 0 && <details><summary>Same job as in another source (first {report.linked_sample.length})</summary><ul>{report.linked_sample.map(item => <li key={item.id}>{item.title} <small className={s.dim}>{item.reason}</small></li>)}</ul></details>}
        {preview!.warnings.length > 0 && <details><summary>{number(preview!.warnings.length)} {preview!.warnings.length === 1 ? "note" : "notes"} about the file</summary><ul>{preview!.warnings.slice(0, 20).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
      </div>}
      <div className="actions">
        <button className="button" formAction={updateUpload} type="submit">Update preview</button>
        <button className="button" formAction={confirmUpload} type="submit" data-primary disabled={!report || fresh + report.known + report.linked === 0}>Load into the database</button>
        <button className="button" formAction={cancelUpload} type="submit" formNoValidate>Cancel</button>
      </div>
    </form>
  </Panel>;
}
