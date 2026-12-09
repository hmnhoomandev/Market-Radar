// Number formatting for the pages: Swiss style, 1'234.

export const number = (value: number) => new Intl.NumberFormat('en-CH').format(value);
