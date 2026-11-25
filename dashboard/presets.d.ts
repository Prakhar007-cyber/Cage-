// Types for presets.js so TypeScript tests can import the exact strings the dashboard ships.
export function presetsFor(slug: string | undefined, lang: string): Record<string, string>;
export const FEATURED: string[];
