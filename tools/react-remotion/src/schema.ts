import {z} from 'zod';

const asset = z.string().min(1).refine(path =>
  !path.includes('\\') && !path.includes(':') &&
  path.split('/').every(part => part !== '' && part !== '.' && part !== '..'),
  'Use paths relative to the project assets folder.');
const color = z.string().regex(/^#[0-9a-f]{6}$/i);

export const projectSchema = z.object({
  name: z.string().trim().min(1),
  headline: z.string().trim().min(1),
  theme: z.object({background: color, foreground: color, accent: color}),
  steps: z.array(z.object({title: z.string().trim().min(1), ios: asset, android: asset})).min(1),
});
export type Project = z.infer<typeof projectSchema>;
