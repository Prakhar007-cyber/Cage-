// Unit: the janitor's orphan rule, including instance scoping (two deployments sharing one
// Docker daemon must not kill each other's live containers).
import { describe, expect, it } from 'vitest';
import { isOrphan, type Listed } from '../../src/sandbox/janitor';

const now = 1_000_000;
const c = (over: Partial<Listed>): Listed => ({
  id: 'x',
  task: '5',
  expires: now + 60,
  state: 'running',
  role: 'sandbox',
  instance: 'me',
  ...over,
});

describe('isOrphan', () => {
  it('removes our container whose task is no longer running', () => {
    expect(isOrphan(c({}), now, new Set(), 'me')).toBe(true);
    expect(isOrphan(c({}), now, new Set([5]), 'me')).toBe(false);
  });

  it('never judges an unlabelled container by task state (its task id may be from another DB)', () => {
    expect(isOrphan(c({ instance: '' }), now, new Set(), 'me')).toBe(false);
  });

  it('still removes expired or stopped containers of any instance', () => {
    expect(isOrphan(c({ instance: '', expires: now - 1 }), now, new Set([5]), 'me')).toBe(true);
    expect(isOrphan(c({ instance: '', state: 'exited' }), now, new Set([5]), 'me')).toBe(true);
  });

  it('leaves non-task containers (pool, attack, analysis) to the expiry rule', () => {
    expect(isOrphan(c({ task: 'analysis-3' }), now, new Set(), 'me')).toBe(false);
    expect(isOrphan(c({ task: 'none', role: 'pool' }), now, new Set(), 'me')).toBe(false);
  });
});
