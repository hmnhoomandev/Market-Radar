// A small RFC 4180 reader for the catalogues in config/*.csv: comma-separated, double quotes around fields
// that contain commas, quotes or line breaks, "" for a quote inside a quoted field. Lines starting with #
// outside quotes are comments. The first row holds the column names.

export type CsvOptions = {
  /** One character; the catalogues use a comma, files from Excel often a semicolon or a tab. */
  delimiter?: string;
  /** Lines starting with # are comments (the catalogues); an uploaded file has none. */
  comments?: boolean;
  /** A row with more cells than the header is an error (the catalogues); an uploaded file's extra cells are dropped. */
  strict?: boolean;
};

export function parseCsv(text: string, options: CsvOptions = {}): Record<string, string>[] {
  const delimiter = options.delimiter ?? ',';
  const comments = options.comments ?? true;
  const strict = options.strict ?? true;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let atLineStart = true;
  let comment = false;
  const source = text.replace(/^﻿/, '');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (comment) {
      if (char === '\n') { comment = false; atLineStart = true; }
      continue;
    }
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (comments && atLineStart && char === '#') { comment = true; continue; }
    atLineStart = false;
    if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index++;
      row.push(field);
      if (row.some(cell => cell !== '')) rows.push(row);
      row = []; field = ''; atLineStart = true;
    } else field += char;
  }
  if (quoted) throw new Error('Unterminated quoted field in CSV.');
  row.push(field);
  if (row.some(cell => cell !== '')) rows.push(row);

  const [header, ...body] = rows;
  if (!header) return [];
  const names = header.map(name => name.trim());
  return body.map((cells, line) => {
    if (strict && cells.length > names.length) throw new Error(`CSV row ${line + 2} has ${cells.length} fields; the header has ${names.length}.`);
    return Object.fromEntries(names.map((name, column) => [name, (cells[column] ?? '').trim()]));
  });
}

/** Splits a multi-value cell such as "Postgres|Postgre SQL". */
export const listCell = (value: string | undefined) => (value ?? '').split('|').map(item => item.trim()).filter(Boolean);

/** Writes rows in the format parseCsv reads: quotes only where a field needs them, \n line ends. */
export function writeCsv(columns: string[], rows: Record<string, unknown>[]) {
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]|^#/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.join(','), ...rows.map(row => columns.map(column => cell(row[column])).join(','))].join('\n') + '\n';
}
