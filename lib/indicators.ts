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
];

export function indicators(text: string, reference: string) {
  return patterns.flatMap(([name, pattern, category]) => {
    const match = pattern.exec(text);
    return match ? [{ name, category, use: 'Mentioned' as const, method: 'Conservative term match', original: match[0], reference, offset: match.index }] : [];
  });
}
