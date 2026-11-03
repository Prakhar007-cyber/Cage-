/**
 * scoring.ts — ICPC-style leaderboard as a pure function (unit-tested, no database).
 *
 * Rules:
 *  - A problem is solved by the first AC submitted during the contest.
 *  - Penalty for a solved problem = minutes from contest start to that AC
 *    + 20 minutes for every rejected attempt before it.
 *  - CE and IE do not count as rejected attempts (not the contestant's algorithmic fault);
 *    WA, TLE, MLE, RE and OLE do. Attempts on unsolved problems add no penalty.
 *  - Order: solved desc, penalty asc, earlier last-AC time, then user id. Equal solved and
 *    penalty share a rank.
 */
import type { Verdict } from '../judge/verdict';

export const PENALTY_PER_REJECT_MIN = 20;
const NOT_PENALISED: ReadonlySet<Verdict> = new Set<Verdict>(['CE', 'IE']);

export interface ScoringSubmission {
  userId: string;
  problemId: number;
  verdict: Verdict;
  createdAt: Date;
}

export interface ProblemCell {
  solved: boolean;
  rejected: number;
  solvedAtMin: number | null;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  solved: number;
  penalty: number;
  problems: Record<string, ProblemCell>;
}

export function computeLeaderboard(
  startsAt: Date,
  problems: Array<{ problemId: number; label: string }>,
  submissions: ScoringSubmission[],
): LeaderboardRow[] {
  const labelOf = new Map(problems.map((p) => [p.problemId, p.label]));
  const users = new Map<string, { cells: Record<string, ProblemCell>; lastAc: number }>();
  const sorted = [...submissions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  for (const s of sorted) {
    const label = labelOf.get(s.problemId);
    if (!label) continue;
    const u = users.get(s.userId) ?? { cells: {}, lastAc: 0 };
    users.set(s.userId, u);
    const cell = (u.cells[label] ??= { solved: false, rejected: 0, solvedAtMin: null });
    if (cell.solved) continue;
    if (s.verdict === 'AC') {
      cell.solved = true;
      cell.solvedAtMin = Math.floor((s.createdAt.getTime() - startsAt.getTime()) / 60_000);
      u.lastAc = Math.max(u.lastAc, cell.solvedAtMin);
    } else if (!NOT_PENALISED.has(s.verdict)) {
      cell.rejected++;
    }
  }

  const rows = [...users.entries()].map(([userId, u]) => {
    const cells = Object.values(u.cells).filter((c) => c.solved);
    return {
      userId,
      solved: cells.length,
      penalty: cells.reduce(
        (sum, c) => sum + c.solvedAtMin! + PENALTY_PER_REJECT_MIN * c.rejected,
        0,
      ),
      lastAc: u.lastAc,
      problems: u.cells,
    };
  });
  rows.sort(
    (a, b) =>
      b.solved - a.solved ||
      a.penalty - b.penalty ||
      a.lastAc - b.lastAc ||
      a.userId.localeCompare(b.userId),
  );
  let rank = 0;
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    if (!prev || prev.solved !== r.solved || prev.penalty !== r.penalty) rank = i + 1;
    return { rank, userId: r.userId, solved: r.solved, penalty: r.penalty, problems: r.problems };
  });
}
