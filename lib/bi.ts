import type { Posting } from './market';

export const dimensions = {
  role: 'Occupation', canton: 'Canton', skill: 'Skill', industry: 'Industry',
  language: 'Posting language', seniority: 'Seniority', source: 'Source', month: 'Month',
} as const;
export type Dimension = keyof typeof dimensions;

function values(row: Posting, dimension: Dimension): string[] {
  if (dimension === 'canton') return row.locations.length ? row.locations : ['Unknown'];
  if (dimension === 'skill') return row.skills.length ? row.skills.map(skill => skill.name) : ['Unknown'];
  if (dimension === 'month') return [row.date.slice(0,7) || 'Unknown'];
  return [row[dimension] || 'Unknown'];
}

export function cube(rows: Posting[], axes: Dimension[]) {
  const groups = new Map<string,{ labels: string[]; postings: Set<string> }>();
  for (const row of rows) {
    const combinations = axes.reduce<string[][]>(
      (tuples, axis) => tuples.flatMap(tuple => [...new Set(values(row,axis))].map(value => [...tuple,value])), [[]]);
    for (const labels of combinations) {
      const key = JSON.stringify(labels);
      const group = groups.get(key) ?? { labels, postings: new Set<string>() };
      group.postings.add(row.id);
      groups.set(key,group);
    }
  }
  return [...groups.values()].map(({labels,postings}) => ({labels,count:postings.size}))
    .sort((a,b) => b.count-a.count || a.labels.join().localeCompare(b.labels.join()));
}


export function drillGroup(rows: Posting[], axes: Dimension[], labels: string[]) {
  return rows.filter(row => axes.every((axis,index) => values(row,axis).includes(labels[index])));
}
