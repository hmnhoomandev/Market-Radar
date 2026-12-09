import { cube, type Dimension } from '../../lib/bi';
import type { Posting } from '../../lib/market';

const colors = ['#a52442','#365c84','#467151','#805527','#694784','#534c52'];

export default function Trend({ rows, axes }: { rows: Posting[]; axes: Dimension[] }) {
  const seriesAxes = axes.filter(axis=>axis!=='month');
  const months = [...new Set(rows.map(row=>row.date.slice(0,7)))].sort().slice(-24);
  const series = cube(rows,seriesAxes).slice(0,6);
  if (!months.length) return <section className="panel"><h2>Monthly trend</h2><p>No records match these filters.</p></section>;
  const groups = new Map(cube(rows,['month',...seriesAxes]).map(group=>[JSON.stringify(group.labels),group.count]));
  const lines = series.map(group=>({
    label:group.labels.join(' · ') || 'All matching postings',
    values:months.map(month=>groups.get(JSON.stringify([month,...group.labels])) ?? 0),
  }));
  const max = Math.max(1,...lines.flatMap(line=>line.values));
  const x = (index: number) => months.length === 1 ? 440 : 54 + index * 778 / (months.length - 1);
  const y = (count: number) => 194 - count * 170 / max;
  return <section className="panel"><h2>Monthly trend</h2>
    <p>Up to six highest-volume groups in the latest 24 observed months. Monthly counts use distinct posting IDs within each group.</p>
    <figure className="analysis-trend">
      <svg role="img" aria-label="Monthly posting counts for the selected groups" viewBox="0 0 870 220">
        {[0,.25,.5,.75,1].map(mark=><g key={mark}><line x1="54" x2="832" y1={y(mark*max)} y2={y(mark*max)} stroke="#e0d8ce" /><text x="45" y={y(mark*max)+4} textAnchor="end">{Math.round(mark*max)}</text></g>)}
        {lines.map((line,index)=><g key={line.label} stroke={colors[index]} fill={colors[index]}>
          <polyline fill="none" strokeWidth="3" points={line.values.map((count,i)=>`${x(i)},${y(count)}`).join(' ')} />
          {line.values.map((count,i)=><circle key={months[i]} cx={x(i)} cy={y(count)} r="3.5"><title>{line.label} · {months[i]} · {count}</title></circle>)}
        </g>)}
        {months.map((month,index)=>(index===months.length-1 || index % Math.ceil(months.length/7)===0) && <text key={month} x={x(index)} y="214" textAnchor="middle">{month}</text>)}
      </svg>
      <figcaption className="actions">{lines.map((line,index)=><span key={line.label}><span style={{color:colors[index]}} aria-hidden="true">● </span>{line.label}</span>)}</figcaption>
    </figure>
    <details><summary>Show monthly counts</summary><div className="table-scroll"><table><thead><tr><th>Group</th>{months.map(month=><th key={month}>{month}</th>)}</tr></thead><tbody>{lines.map(line=><tr key={line.label}><th scope="row">{line.label}</th>{line.values.map((count,i)=><td key={months[i]}>{count}</td>)}</tr>)}</tbody></table></div></details>
  </section>;
}
