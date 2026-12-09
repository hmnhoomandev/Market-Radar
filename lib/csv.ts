// CSV for the downloads: comma-separated, CRLF line ends. Text that a spreadsheet would run as a formula gets a
// leading apostrophe, so a posting title such as "=HYPERLINK(...)" stays text.

export type CsvValue = string | number | boolean | null;

const cell = (value: CsvValue) => {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const csv = (rows: CsvValue[][]) => rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';

/** A CSV download; the byte order mark makes Excel read the file as UTF-8. */
export const csvResponse = (body: string, filename: string) => new Response('﻿' + body, {
  headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  },
});
