import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { defaultPolicy, defaultPulse, monitorSettings } from '../../../lib/monitor-settings';
import { reportFrequencies } from '../../../lib/metrics/pulse-calendar';
import { defaultEmailSections, emailSections } from '../../../lib/metrics/pulse-message';
import { testTransport } from '../../../lib/pulse-delivery';
import { one, type Query } from '../../../lib/query';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { savePolicy, savePulse, sendPulseTest } from './actions';
import s from './monitor.module.css';

const explanations = { daily: 'Yesterday', weekly: 'Monday · previous Monday to Sunday', monthly: 'First day · previous calendar month' };

const messages: Record<string, string> = {
  saved: 'Delivery schedule saved.',
  rules: 'Selection rules saved.',
  sent: 'The email service accepted the test message.',
  failed: 'The test could not be delivered. Check the email service and try again.',
  invalid: 'Choose at least one frequency and content section, and enter up to 30 valid addresses.',
  'invalid-test': 'Choose a frequency, enter an address and configure a test email transport.',
  'not-approved': 'Use the approved test address in the server configuration.',
  recent: 'This edition was submitted for this address in the last minute.',
};

export default async function MonitorSettings({ searchParams }: { searchParams: Promise<Query> }) {
  if (!await isEditor()) redirect('/settings');
  const db = await database();
  const [schedule, rules, receipts] = await Promise.all([
    monitorSettings(db, 'pulse', defaultPulse), monitorSettings(db, 'policy', defaultPolicy),
    db.query<{ id: string; recipient: string; subject: string; transport: string; status: string }>(
      'SELECT id, recipient, subject, transport, status FROM radar_pulse_receipts ORDER BY created_at DESC LIMIT 8'),
  ]);
  const status = messages[one(await searchParams, 'status')];
  const transport = testTransport();
  return <main id="content" className={s.page}>
    <PageHead title="Market Pulse & policy settings"><Link href="/brief?demoEmail=1#email-preview" className="button quiet">Preview email in Market Pulse</Link></PageHead>
    {status && <p role="status" className="notice">{status}</p>}
    <div className={s.grid}>
      <Panel title="Recipients & delivery schedule" id="recipients">
        <form action={savePulse} className={s.form}>
          <label>Approved recipients<textarea name="recipients" rows={5} defaultValue={schedule.recipients.join('\n')} placeholder="One email address per line" /></label>
          <small>One address per line. These recipients receive scheduled reports.</small>
          <fieldset><legend>Report frequency</legend>
            {reportFrequencies.map(frequency => <label className={s.choice} key={frequency}>
              <input type="checkbox" name="frequency" value={frequency} defaultChecked={schedule.frequencies.includes(frequency)} />
              <span><strong>{frequency[0].toUpperCase() + frequency.slice(1)}</strong><small>{explanations[frequency]}</small></span>
            </label>)}
          </fieldset>
          <fieldset><legend>Email content</legend>
            {defaultEmailSections.map(section => <label key={section} className={s.choice}>
              <input type="checkbox" name="section" value={section} defaultChecked={(schedule.sections ?? defaultEmailSections).includes(section)} />
              {emailSections[section]}
            </label>)}
          </fieldset>
          <label className={s.choice}><input type="checkbox" name="enabled" defaultChecked={!schedule.paused} /> Enable the scheduled sends</label>
          <p>The scheduler uses Zürich time. Each selected edition can send independently.</p>
          <button>Save schedule</button>
        </form>
      </Panel>
      <Panel title="Send a test email">
        <p>{transport === 'mailpit' ? 'Free local test inbox. The email is captured on this Mac.' :
          transport === 'resend' ? 'Resend sends to the approved test address. The test uses the same data guests see.' : 'Set up Mailpit or Resend to enable a test send.'}</p>
        <form action={sendPulseTest} className={s.form}>
          <label>Test email address<input type="email" name="to" required maxLength={254} /></label>
          <label>Test edition<select name="frequency" defaultValue="weekly">{reportFrequencies.map(value =>
            <option key={value} value={value}>{value}</option>)}</select></label>
          <button disabled={!transport}>Send test email</button>
        </form>
        {transport === 'mailpit' && <p><a href="http://127.0.0.1:8025/" target="_blank" rel="noreferrer">Open the Mailpit inbox ↗</a></p>}
        {receipts.rows.length > 0 && <div className="table-scroll"><table><thead><tr><th>Recipient</th><th>Edition</th><th>Result</th></tr></thead><tbody>
          {receipts.rows.map(receipt => <tr key={receipt.id}><td>{receipt.recipient}</td><td>{receipt.subject}</td><td>{receipt.status} · {receipt.transport}</td></tr>)}
        </tbody></table></div>}
      </Panel>
    </div>
    <Panel title="Policy watch selection rules" id="policy-rules">
      <p>Write keywords or short phrases, one per line. Matching is case- and accent-insensitive against the publisher, topic, headline and available summary. Empty fields use the default selection.</p>
      <form action={savePolicy} className={s.form}>
        <div className={s.criteria}>
          <label>Include any of<textarea rows={4} name="include" defaultValue={rules.include.join('\n')} placeholder="apprenticeship, préapprentissage" /></label>
          <label>Exclude any of<textarea rows={4} name="exclude" defaultValue={rules.exclude.join('\n')} placeholder="sports festival" /></label>
          <label>Mark as priority<textarea rows={4} name="priority" defaultValue={rules.priority.join('\n')} placeholder="work permit, permis de travail" /></label>
        </div>
        <button>Save policy rules</button>
        <Link href="/policy" className="button quiet">View policy watch</Link>
      </form>
    </Panel>
  </main>;
}
