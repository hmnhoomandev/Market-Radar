import Link from 'next/link';
import { demo, demoSource, number } from '../../lib/market';

export default function StudioDemo() {
  const rows = demo.slice(0,8);
  return <div className="studio-demo">
    <div className="studio-demo-grid">
      <section className="panel">
        <p className="eyebrow">SOURCE CATALOGUE</p>
        <h2>{demoSource}</h2>
        <p>Swiss postings across ten target role families and three cross-industry occupations.</p>
        <dl className="definition-grid">
          <div><dt>Source type</dt><dd>Synthetic fixture</dd></div>
          <div><dt>Postings</dt><dd>{number(demo.length)}</dd></div>
          <div><dt>Reporting period</dt><dd>Jun–Nov 2026</dd></div>
        </dl>
      </section>
      <section className="panel studio-demo-workflow">
        <p className="eyebrow">IMPORT WORKFLOW</p>
        <h2>From source to published record</h2>
        <ol><li>Private intake keeps the original and editable working data.</li><li>Local or authorised AI extraction proposes indicators for review.</li><li>A separate clean database stores validated candidates before publication.</li></ol>
        <p>Editors use this workflow in the private workspace.</p>
      </section>
    </div>
    <section className="panel">
      <div className="panel-heading"><div><h2>Records</h2><p>Sample from the synthetic dataset</p></div><Link className="text-link" href="/roles">Explore all {number(demo.length)}</Link></div>
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">Role</th><th scope="col">Industry</th><th scope="col">Language</th><th scope="col">Seniority</th><th scope="col">First posted</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <th scope="row"><Link href={'/posting?id=' + row.id}>{row.title}</Link></th>
          <td>{row.industry}</td><td>{row.language}</td><td>{row.seniority}</td><td>{row.date}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </div>;
}
