const patterns: [string, RegExp, 'Technical' | 'Transversal'][] = [
  ['Power BI', /\bpower\s?bi\b/i, 'Technical'],
  ['Excel', /\bexcel\b/i, 'Technical'],
  ['SQL', /\bsql\b/i, 'Technical'],
  ['Python', /\bpython\b/i, 'Technical'],
  ['ERP', /\b(?:erp|sap)\b/i, 'Technical'],
  ['Accounting', /\b(?:accounting|buchhaltung|comptabilité|contabilità)\b/i, 'Technical'],
  ['Project management', /\b(?:project management|projektmanagement|gestion de projet|gestione di progetti)\b/i, 'Transversal'],
  ['Communication', /\b(?:communication skills|kommunikationsfähigkeit|compétences en communication|capacità comunicative)\b/i, 'Transversal'],
  ['Teamwork', /\b(?:teamwork|teamfähigkeit|travail en équipe|lavoro di squadra)\b/i, 'Transversal'],
  ['Data visualization', /\b(?:data visuali[sz]ation|datenvisualisierung|visualisation des données|visualizzazione dei dati)\b/i, 'Technical'],
  ['TypeScript', /\btypescript\b/i, 'Technical'],
  ['JavaScript', /\bjavascript\b/i, 'Technical'],
  ['Java', /\bjava\b/i, 'Technical'],
  ['C#', /(?<!\w)c#(?!\w)/i, 'Technical'],
  ['Git', /\bgit\b/i, 'Technical'],
  ['Docker', /\bdocker\b/i, 'Technical'],
  ['Kubernetes', /\bkubernetes\b/i, 'Technical'],
  ['Cloud computing', /\b(?:cloud computing|aws|azure|google cloud)\b/i, 'Technical'],
  ['Cybersecurity', /\b(?:cybersecurity|it-sicherheit|cybersécurité|sicurezza informatica)\b/i, 'Technical'],
  ['Software testing', /\b(?:software testing|test automation|testautomatisierung|automatisation des tests)\b/i, 'Technical'],
  ['Data protection', /\b(?:data protection|datenschutz|protection des données|protezione dei dati)\b/i, 'Technical'],
  ['Financial reporting', /\b(?:financial reporting|finanzberichterstattung|reporting financier|rendicontazione finanziaria)\b/i, 'Technical'],
  ['CRM', /\b(?:crm|salesforce)\b/i, 'Technical'],
  ['Process improvement', /\b(?:process improvement|prozessoptimierung|amélioration des processus|miglioramento dei processi)\b/i, 'Transversal'],
  ['Problem solving', /\b(?:problem solving|problemlösung|résolution de problèmes|risoluzione dei problemi)\b/i, 'Transversal'],
  ['Stakeholder management', /\b(?:stakeholder management|gestion des parties prenantes|gestione degli stakeholder)\b/i, 'Transversal'],
];

type Alias = { term: string; name: string; category: 'Technical' | 'Transversal'; taxonomyId?: string };
let aliases: Alias[] | undefined;

function configuredAliases() {
  if (aliases) return aliases;
  try {
    const raw = process.env.RADAR_SKILL_ALIASES_JSON || '[]';
    const decoded: unknown = JSON.parse(raw.slice(0,64_000));
    aliases = Array.isArray(decoded) ? decoded.slice(0,500).filter((entry): entry is Alias =>
      entry && typeof entry.term === 'string' && entry.term.trim().length >= 2 && entry.term.length <= 100 &&
      typeof entry.name === 'string' && entry.name.trim().length > 0 && entry.name.length <= 100 &&
      ['Technical','Transversal'].includes(entry.category) &&
      (entry.taxonomyId === undefined || typeof entry.taxonomyId === 'string' && entry.taxonomyId.length <= 200)) : [];
  } catch { aliases = []; }
  return aliases;
}

export function skillAlias(term: string) {
  return configuredAliases().find(alias => alias.term.trim().toLowerCase() === term.trim().toLowerCase());
}

export function indicators(text: string, reference: string) {
  const standard = patterns.flatMap(([name, pattern, category]) => {
    const match = pattern.exec(text);
    return match ? [{ name, category, use: 'Mentioned' as const, method: 'Conservative term match', original: match[0], reference, offset: match.index }] : [];
  });
  const custom = configuredAliases().flatMap(alias => {
    const escaped = alias.term.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const match = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])','iu').exec(text);
    return match ? [{ name:alias.name, category:alias.category, use:'Mentioned' as const, method:'Configured term match',
      original:match[0], reference, offset:match.index, taxonomyId:alias.taxonomyId }] : [];
  });
  return [...new Map([...standard,...custom].map(item=>[item.name.toLowerCase(),item])).values()];
}
