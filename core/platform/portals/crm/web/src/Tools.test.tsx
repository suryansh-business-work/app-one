import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.ts';
import { emailsFromCsv } from './EmailVerifier.tsx';

describe('CSV helpers', () => {
  it('reads quoted cells, escaped quotes, CRLF and blank lines', () => {
    expect(parseCsv('﻿name,notes\r\n"Blue, Cafe","Said ""hi"""\r\n\r\nGreen,\n')).toEqual([['name', 'notes'], ['Blue, Cafe', 'Said "hi"'], ['Green', '']]);
  });

  it('finds the email column and refuses files without one', () => {
    expect(emailsFromCsv('Name,E-mail\nA,A@x.com\nB,a@x.com\nC,')).toEqual({ emails: ['a@x.com'], error: null });
    expect(emailsFromCsv('name\nA').error).toBe('No email column found. Name a column "email".');
  });

});
