// Unit: language table invariants and the {memoryMb} run placeholder (JVM heap = problem limit).
import { describe, expect, it } from 'vitest';
import { getLanguage, LANGUAGES, runCommand } from '../../src/languages';

describe('languages', () => {
  it('fills the memory placeholder and leaves other argv untouched', () => {
    expect(runCommand(getLanguage('java'), 256)).toContain('-Xmx256m');
    expect(runCommand(getLanguage('cpp'), 256)).toEqual(['./main']);
  });

  it('every language has an image, a source file and sane limits', () => {
    for (const l of Object.values(LANGUAGES)) {
      expect(l.image).toMatch(/^cage-[a-z]+:\d+$/);
      expect(l.compile?.length ?? 1).toBeGreaterThan(0);
      expect(l.timeMultiplier).toBeGreaterThanOrEqual(1);
      expect(l.memoryOverheadMb).toBeGreaterThanOrEqual(0);
      expect(l.run.join(' ')).not.toMatch(/\{(?!memoryMb\})/); // only known placeholders
    }
  });
});
