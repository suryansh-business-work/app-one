/** How the shop dresses up for a festival or a sale: a greeting with its colour and picture, and something that falls or glows over the page. */
import Box from '@mui/material/Box';
import { getContrastRatio, keyframes } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useStore } from './api.ts';

/** A colour behind a text, with the text dark or light so that it can be read. */
export const onColour = (colour?: string | null) => (colour ? { bgcolor: colour, color: getContrastRatio(colour, '#ffffff') >= 4.5 ? '#ffffff' : '#111111' } : {});

/** The large line on the first page. */
export function Greeting() {
  const { facts, image } = useStore();
  const { occasion } = facts;
  if (!occasion?.greeting && !occasion?.background) return null;
  const picture = occasion.background && {
    // Dark enough under the text, whatever the picture is.
    backgroundImage: `linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), url("${image(occasion.background)}")`, backgroundSize: 'cover', backgroundPosition: 'center', color: '#ffffff',
  };
  return (
    <Box component="section" aria-label={occasion.name} sx={{ borderRadius: 2, px: 3, py: { xs: 4, md: 7 }, textAlign: 'center', bgcolor: 'action.hover', ...onColour(occasion.colour), ...picture }}>
      <Typography component="p" variant="h1" sx={{ overflowWrap: 'anywhere' }}>{occasion.greeting || occasion.name}</Typography>
    </Box>
  );
}

const fall = keyframes({ from: { transform: 'translateY(-10vh) rotate(0)' }, to: { transform: 'translateY(110vh) rotate(360deg)' } });
const glow = keyframes({ '0%, 100%': { opacity: 0.25 }, '50%': { opacity: 1 } });
const PIECES: Record<string, { signs: string[]; colours: string[] }> = {
  snow: { signs: ['❄'], colours: ['#9cc9ee'] },
  confetti: { signs: ['■', '●', '▲'], colours: ['#e11d48', '#0ea5e9', '#f59e0b', '#16a34a'] },
  petals: { signs: ['❀'], colours: ['#f472b6', '#fb923c'] },
  hearts: { signs: ['♥'], colours: ['#e11d48', '#f472b6'] },
  lights: { signs: ['●'], colours: ['#f59e0b', '#e11d48', '#16a34a', '#0ea5e9'] },
};
const HOW_MANY = 18;

/** Only to look at: nothing can be clicked or read in it, and it stays away from people who asked for less movement. */
export function Effect({ name }: Readonly<{ name?: string | null }>) {
  const of = PIECES[name ?? ''];
  if (!of) return null;
  const still = name === 'lights';
  return (
    <Box aria-hidden data-testid="effect" sx={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 5, '@media (prefers-reduced-motion: reduce), print': { display: 'none' } }}>
      {Array.from({ length: HOW_MANY }, (_, i) => (
        <Box key={i} component="span" sx={{
          position: 'absolute', top: 0, left: `${(i * 100) / HOW_MANY + 2}%`, color: of.colours[i % of.colours.length], fontSize: 10 + (i % 4) * 4, opacity: 0.7,
          animation: `${still ? glow : fall} ${still ? 2 + (i % 3) : 9 + (i % 5) * 2}s ${still ? 'ease-in-out' : 'linear'} -${i * 1.7}s infinite`,
        }}>{of.signs[i % of.signs.length]}</Box>
      ))}
    </Box>
  );
}
