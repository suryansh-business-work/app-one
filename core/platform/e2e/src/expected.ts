/** Errors a page causes on purpose. Each needs a reason; everything else fails the test. */
export type Expected = { portal?: string; problem: RegExp; reason: string };

export const expected: readonly Expected[] = [];
