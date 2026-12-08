import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { cantons, type Posting } from './market';

export type RawRow = Record<string, string>;
export const fields = ['title', 'role', 'employer', 'industry', 'locations', 'seniority', 'language', 'date', 'closed', 'skills', 'experience', 'qualification', 'externalId'] as const;
export type Field = typeof fields[number];
export type Mapping = Partial<Record<Field, string>>;
export type InputRow = { cells: RawRow; reference: string };
export type ImportRow = { posting?: Posting; reference: string; fingerprint?: string; error?: string };

const aliases: Record<Field, string[]> = {
  title: ['titel', 'stellenbezeichnung', 'titre', 'poste', 'titolo', 'job title'],
  role: ['occupation', 'beruf', 'metier', 'professione'],
  employer: ['arbeitgeber', 'employeur', 'datore di lavoro', 'company', 'unternehmen', 'entreprise'],
  industry: ['branche', 'secteur', 'settore', 'sector'],
  locations: ['canton', 'kanton', 'cantone', 'location', 'ort', 'lieu', 'luogo'],
  seniority: ['senioritat', 'niveau', 'livello', 'level'],
  language: ['sprache', 'langue', 'lingua'],
  date: ['datum', 'date de publication', 'data', 'publication date', 'published at'],
  closed: ['date de cloture', 'ablaufdatum', 'data di chiusura'],
  skills: ['kompetenzen', 'competences', 'competenze', 'kenntnisse'],
  experience: ['erfahrung', 'experience', 'esperienza'],
  qualification: ['qualifikation', 'formation', 'qualifica'],
  externalId: ['id', 'ref', 'reference', 'identifiant', 'external id'],
};

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const skills: Record<string, string> = { 'microsoft excel': 'Excel', 'ms excel': 'Excel', 'accessibilite': 'Accessibility', 'barrierefreiheit': 'Accessibility', 'accessibilita': 'Accessibility', 'kommunikation': 'Communication', 'comunicazione': 'Communication' };
const splits = (value: string) => value.split(/[,;|]/).map(item => item.trim()).filter(Boolean);

export function infer(headers: string[]): Mapping {
  return Object.fromEntries(fields.map(field => [field, headers.find(header => [normalize(field), ...aliases[field]].includes(normalize(header))) ?? '']));
}

function dateString(value: string) {
  if (!value) return '';
  const iso = value.match(/^(\d{4})-(\d\d)-(\d\d)(?:$|T)/);
  const european = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const date = iso?.[0].slice(0, 10) ?? (european ? [european[3], european[2].padStart(2,'0'), european[1].padStart(2,'0')].join('-') : '');
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

export function mapRows(rows: InputRow[], mapping: Mapping, source: string): ImportRow[] {
  return rows.map(({ cells, reference }) => {
    const get = (field: Field) => {
      const selected = mapping[field];
      if (!selected) return '';
      if (selected in cells) return cells[selected].trim();
      const names = [normalize(field), ...aliases[field]];
      if (!names.includes(normalize(selected))) return '';
      const equivalent = Object.keys(cells).find(key => names.includes(normalize(key)));
      return equivalent ? cells[equivalent].trim() : '';
    };
    const title = get('title');
    const employer = get('employer');
    const date = dateString(get('date'));
    const closed = dateString(get('closed'));
    if (!title || !employer || !date || (get('closed') && (!closed || closed <= date))) return { reference, error: 'Title, employer and valid posting dates are required.' };
    const fingerprint = digest(JSON.stringify([normalize(title), normalize(employer), date]));
    const locations = [...new Set(splits(get('locations')).map(value => Object.entries(cantons).find(([code, name]) => [normalize(code), normalize(name)].includes(normalize(value)))?.[0] ?? value.toUpperCase()).filter(value => value in cantons))];
    const rawLevel = normalize(get('seniority'));
    const seniority = ['Junior', 'Intermediate', 'Senior'].find(level => normalize(level) === rawLevel) ?? 'Unknown';
    const language = ({ de: 'German', deutsch: 'German', fr: 'French', francais: 'French', it: 'Italian', italiano: 'Italian', en: 'English', english: 'English' } as Record<string, string>)[normalize(get('language'))] ?? (get('language') || 'Unknown');
    const posting: Posting = {
      id: get('externalId') ? digest(JSON.stringify([source, get('externalId')])) : fingerprint,
      title, employer, date, closed: closed || null, locations, seniority, language,
      role: get('role') || title, industry: get('industry') || 'Unknown', source,
      internship: /\b(intern(ship)?|stage|praktikum|tirocinio)\b/i.test(title),
      skills: splits(get('skills')).map(original => {
        const [term, qualifier] = original.split(':').map(part => part.trim());
        const use = (['Required', 'Preferred', 'Used', 'Mentioned'] as const).find(item => normalize(item) === normalize(qualifier ?? '')) ?? 'Mentioned';
        return { name: skills[normalize(term)] ?? term, use, original, method: 'Mapped column', reference };
      }).filter(skill => skill.name),
      experience: get('experience') || undefined, qualification: get('qualification') || undefined, evidence: reference,
    };
    return { posting, reference, fingerprint };
  });
}

function delimited(text: string, delimiter: string) {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const finish = () => { row.push(field); result.push(row); row = []; field = ''; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && (quoted || field === '')) {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === delimiter) { row.push(field); field = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) { finish(); if (char === '\r' && text[i + 1] === '\n') i++; }
    else field += char;
  }
  if (quoted) throw new Error('An imported cell is missing its closing quote.');
  if (field || row.length) finish();
  return result;
}

function tabular(rows: string[][], sheet: string): InputRow[] {
  const [header, ...records] = rows;
  if (!header) return [];
  const keys = header.map((name, index) => name.trim() || `Column ${index + 1}`);
  if (new Set(keys).size !== keys.length) throw new Error(`Duplicate column labels in ${sheet}.`);
  return records.flatMap((row, index) => row.some(Boolean) ? [{ cells: Object.fromEntries(keys.map((key, column) => [key, row[column] ?? ''])), reference: `${sheet}, row ${index + 2}` }] : []);
}

export async function parseFile(file: File): Promise<InputRow[]> {
  const extension = file.name.toLowerCase().split('.').at(-1);
  if (file.size > 4_000_000) throw new Error('Files must be 4 MB or smaller.');
  if (extension === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const buffer = await file.arrayBuffer();
    await workbook.xlsx.load(buffer);
    return workbook.worksheets.flatMap(sheet => {
      const rows = Array.from({ length: sheet.rowCount }, (_, index) => {
        const row = sheet.getRow(index + 1);
        return Array.from({ length: sheet.getRow(1).cellCount }, (_, col) => {
          const cell = row.getCell(col + 1);
          return cell.value instanceof Date ? cell.value.toISOString().slice(0,10) : cell.text;
        });
      });
      return tabular(rows, sheet.name);
    });
  }
  const text = (await file.text()).replace(/^\uFEFF/, '');
  if (extension === 'json' || extension === 'jsonl') {
    const data: unknown = extension === 'jsonl' ? text.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line)) : JSON.parse(text);
    if (!Array.isArray(data) || data.some(record => !record || typeof record !== 'object' || Array.isArray(record))) throw new Error('Provide an array of objects or one object per JSONL line.');
    return data.map((record, index) => ({ reference: `Record ${index + 1}`, cells: Object.fromEntries(Object.entries(record).map(([key, value]) => [key, Array.isArray(value) ? value.join('; ') : value == null ? '' : String(value)])) }));
  }
  const header = text.split(/\r?\n/, 1)[0];
  if (extension === 'tsv' || extension === 'csv' || (extension === 'txt' && /[\t,;]/.test(header))) {
    const delimiter = extension === 'tsv' || header.includes('\t') ? '\t' : header.includes(';') ? ';' : ',';
    return tabular(delimited(text, delimiter), 'Upload');
  }
  if (extension === 'txt') {
    const entries = text.split(/\r?\n/).map(line => line.match(/^([^:]+):\s*(.+)$/)).filter(match => match !== null);
    return entries.length ? [{ reference: 'Text, lines 1–' + text.split(/\r?\n/).length, cells: Object.fromEntries(entries.map(match => [match[1].trim(), match[2]])) }] : [];
  }
  return [];
}
