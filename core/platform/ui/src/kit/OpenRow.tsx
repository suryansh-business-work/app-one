import TableRow, { type TableRowProps } from '@mui/material/TableRow';
import type { KeyboardEvent } from 'react';
import { tokens } from '../theme.ts';

type Props = Readonly<{
  /** Left out for a row that opens nothing (a deleted record): then it is an ordinary row. */
  onOpen?: (() => void) | undefined;
} & Omit<TableRowProps, 'onClick' | 'onKeyDown' | 'tabIndex' | 'sx'>>;

const OPENS = { cursor: 'pointer', '&:focus-visible': { outline: `2px solid ${tokens.focus}`, outlineOffset: -2 } } as const;

/** A table row that opens something: by a click anywhere in it, and by Enter when it has the focus. */
export function OpenRow({ onOpen, ...row }: Props) {
  if (!onOpen) return <TableRow hover {...row} />;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && event.target === event.currentTarget) onOpen();
  };
  return <TableRow hover {...row} tabIndex={0} onClick={onOpen} onKeyDown={onKeyDown} sx={OPENS} />;
}
