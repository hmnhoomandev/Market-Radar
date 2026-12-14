// A small reader of XLSX workbooks, so that an Excel file can be uploaded without a library: an XLSX is a zip of XML
// files. It reads the cell values of the first sheet that has any, with dates and percentages as their number format
// shows them. Formulas give their stored result. The old binary XLS format is not read.

import { inflateRawSync } from 'node:zlib';

/** More than any posting export needs; a file that unpacks to more is refused. */
const MAX_PART_BYTES = 100 * 1024 * 1024;
const broken = () => new Error('That file is not a readable XLSX workbook. Save it again as .xlsx, or export it as CSV.');

/** The files inside a zip, by name, each unpacked when asked for. */
function unzip(bytes: Buffer) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  const entries = new Map<string, () => string>();
  let at = bytes.readUInt32LE(end + 16);
  for (let index = bytes.readUInt16LE(end + 10); index > 0; index--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw broken();
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const local = bytes.readUInt32LE(at + 42);
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength);
    entries.set(name, () => {
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data.toString('utf8');
      if (method !== 8) throw broken();
      try { return inflateRawSync(data, { maxOutputLength: MAX_PART_BYTES }).toString('utf8'); } catch { throw broken(); }
    });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return entries;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string) => text
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name: string) => name[0] === '#'
    ? String.fromCodePoint(Number(name[1].toLowerCase() === 'x' ? `0x${name.slice(2)}` : name.slice(1)))
    : entities[name] ?? whole)
  .replace(/_x([0-9a-f]{4})_/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
/** Some writers put a namespace prefix on every element; it says nothing here. */
const plain = (xml: string) => xml.replace(/<(\/?)[a-z]\w*:/gi, '<$1');
const attribute = (attributes: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
/** Every element of this name: its attributes and what is inside it. */
const elements = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${name}>)`, 'g'))]
  .map(match => ({ attributes: match[1], inner: match[2] ?? '' }));
const textOf = (xml: string) => elements(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, ''), 't').map(item => decode(item.inner)).join('');

type NumberKind = 'date' | 'percent' | 'plain';

/** What each cell style makes of a number. */
function styleKinds(xml: string): NumberKind[] {
  const codes = new Map(elements(xml, 'numFmt').map(item => [Number(attribute(item.attributes, 'numFmtId')), decode(attribute(item.attributes, 'formatCode') ?? '')]));
  const kind = (id: number): NumberKind => {
    if ((id >= 14 && id <= 17) || id === 22) return 'date';
    if (id === 9 || id === 10) return 'percent';
    const code = (codes.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return /[yd]/i.test(code) ? 'date' : code.includes('%') ? 'percent' : 'plain';
  };
  const styles = elements(xml, 'cellXfs')[0]?.inner ?? '';
  return elements(styles, 'xf').map(item => kind(Number(attribute(item.attributes, 'numFmtId') ?? 0)));
}

/** A day count since Excel's first day as an ISO date, with the time when it has one. */
function isoDate(serial: number, from1904: boolean) {
  const start = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const stamp = new Date(start + Math.round(serial * 24 * 60) * 60_000).toISOString();
  return stamp.slice(11, 16) === '00:00' ? stamp.slice(0, 10) : `${stamp.slice(0, 16)}:00Z`;
}

const columnOf = (reference: string) => [...reference.replace(/\d+$/, '')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The rows of the first sheet that holds anything, as text; empty rows are left out. */
export function readXlsx(bytes: Buffer): string[][] {
  const files = unzip(bytes);
  const read = (name: string) => plain(files.get(name)?.() ?? '');
  const workbook = read('xl/workbook.xml');
  if (!workbook) throw broken();
  const targets = new Map(elements(read('xl/_rels/workbook.xml.rels'), 'Relationship')
    .map(item => [attribute(item.attributes, 'Id'), attribute(item.attributes, 'Target') ?? '']));
  const shared = elements(read('xl/sharedStrings.xml'), 'si').map(item => textOf(item.inner));
  const kinds = styleKinds(read('xl/styles.xml'));
  const from1904 = /<workbookPr[^>]*date1904="(1|true)"/.test(workbook);

  for (const sheet of elements(workbook, 'sheet')) {
    const target = targets.get(attribute(sheet.attributes, 'r:id'));
    if (!target) continue;
    const xml = read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows: string[][] = [];
    for (const row of elements(xml, 'row')) {
      const cells: string[] = [];
      for (const cell of elements(row.inner, 'c')) {
        const reference = attribute(cell.attributes, 'r');
        const column = reference ? columnOf(reference) : cells.length;
        const type = attribute(cell.attributes, 't');
        const raw = decode(elements(cell.inner, 'v')[0]?.inner ?? '');
        let value = raw;
        if (type === 's') value = shared[Number(raw)] ?? '';
        else if (type === 'inlineStr') value = textOf(cell.inner);
        else if (type === 'b') value = raw === '1' ? 'true' : 'false';
        else if ((!type || type === 'n') && raw !== '') {
          const kind = kinds[Number(attribute(cell.attributes, 's') ?? 0)];
          if (kind === 'date') value = isoDate(Number(raw), from1904);
          else if (kind === 'percent') value = `${Math.round(Number(raw) * 100)}%`;
        }
        if (column >= 0 && column < 500) cells[column] = value.trim();
      }
      if (cells.some(Boolean)) rows.push(Array.from(cells, value => value ?? ''));
    }
    if (rows.length) return rows;
  }
  return [];
}
