// Unit: ICPC scoring — solved count, penalty minutes, 20-minute rejects, CE not penalised, ties.
import { describe, expect, it } from 'vitest';
import { computeLeaderboard } from '../../src/services/scoring';

const start = new Date('2026-01-01T10:00:00Z');
const at = (min: number) => new Date(start.getTime() + min * 60_000 + 5_000);
const problems = [
  { problemId: 1, label: 'A' },
  { problemId: 2, label: 'B' },
];

describe('computeLeaderboard', () => {
  it('penalty = AC minute + 20 per rejected attempt before AC', () => {
    const rows = computeLeaderboard(start, problems, [
      { userId: 'u', problemId: 1, verdict: 'WA', createdAt: at(3) },
      { userId: 'u', problemId: 1, verdict: 'TLE', createdAt: at(5) },
      { userId: 'u', problemId: 1, verdict: 'AC', createdAt: at(10) },
      { userId: 'u', problemId: 1, verdict: 'WA', createdAt: at(12) }, // after AC: ignored
    ]);
    expect(rows[0]).toMatchObject({ userId: 'u', solved: 1, penalty: 10 + 40 });
    expect(rows[0]!.problems.A).toEqual({ solved: true, rejected: 2, solvedAtMin: 10 });
  });

  it('CE and IE are not penalised; unsolved attempts add nothing', () => {
    const rows = computeLeaderboard(start, problems, [
      { userId: 'u', problemId: 1, verdict: 'CE', createdAt: at(1) },
      { userId: 'u', problemId: 1, verdict: 'IE', createdAt: at(2) },
      { userId: 'u', problemId: 1, verdict: 'AC', createdAt: at(7) },
      { userId: 'u', problemId: 2, verdict: 'WA', createdAt: at(8) },
    ]);
    expect(rows[0]).toMatchObject({ solved: 1, penalty: 7 });
    expect(rows[0]!.problems.B).toEqual({ solved: false, rejected: 1, solvedAtMin: null });
  });

  it('orders by solved desc, then penalty asc, and shares ranks on ties', () => {
    const rows = computeLeaderboard(start, problems, [
      { userId: 'slow', problemId: 1, verdict: 'AC', createdAt: at(50) },
      { userId: 'fast', problemId: 1, verdict: 'AC', createdAt: at(5) },
      { userId: 'both', problemId: 1, verdict: 'AC', createdAt: at(90) },
      { userId: 'both', problemId: 2, verdict: 'AC', createdAt: at(95) },
      { userId: 'tieA', problemId: 2, verdict: 'AC', createdAt: at(30) },
      { userId: 'tieB', problemId: 2, verdict: 'AC', createdAt: at(30) },
    ]);
    expect(rows.map((r) => [r.userId, r.rank])).toEqual([
      ['both', 1],
      ['fast', 2],
      ['tieA', 3],
      ['tieB', 3],
      ['slow', 5],
    ]);
  });

  it('ignores submissions to problems outside the contest', () => {
    expect(
      computeLeaderboard(start, problems, [
        { userId: 'x', problemId: 99, verdict: 'AC', createdAt: at(1) },
      ]),
    ).toEqual([]);
  });
});
