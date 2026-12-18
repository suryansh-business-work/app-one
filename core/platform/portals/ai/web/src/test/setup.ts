/** jsdom has no canvas: charts draw nothing in the tests, which read their "Table" view or the figures around them. */
import { vi } from 'vitest';

vi.mock('react-chartjs-2', () => ({ Bar: () => null, Doughnut: () => null, Line: () => null }));
