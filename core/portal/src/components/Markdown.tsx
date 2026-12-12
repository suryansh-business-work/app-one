import { Box } from '@mui/material';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { monoFont } from '../theme.ts';

export function Markdown({ content }: { content: string }) {
  return (
    <Box
      sx={{
        lineHeight: 1.7,
        '& h1': { fontSize: '1.75rem', mt: 0 },
        '& h2': { fontSize: '1.3rem', mt: 4, pb: 0.5, borderBottom: 1, borderColor: 'divider' },
        '& h3': { fontSize: '1.1rem', mt: 3 },
        '& a': { color: 'primary.main' },
        '& code': { fontFamily: monoFont, fontSize: '0.88em', px: 0.5, borderRadius: 1, bgcolor: 'action.hover' },
        '& pre': { p: 2, overflowX: 'auto', borderRadius: 1, bgcolor: 'action.hover' },
        '& pre code': { p: 0, bgcolor: 'transparent' },
        '& table': { borderCollapse: 'collapse', width: '100%', my: 2, display: 'block', overflowX: 'auto' },
        '& th, & td': { border: 1, borderColor: 'divider', p: 1, textAlign: 'left', verticalAlign: 'top' },
        '& th': { bgcolor: 'action.hover' },
        '& li': { mb: 0.5 },
      }}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </Box>
  );
}
