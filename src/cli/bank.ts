/**
 * bank.ts — `cage bank`: loads the 200-problem bank (src/bank) into the database.
 * Idempotent: an existing slug is updated in place (tests regenerated deterministically), so
 * re-running never duplicates problems and keeps submission history attached.
 */
import { allBankProblems } from '../bank/all';
import { toProblemInput } from '../bank/index';
import { pool } from '../db';
import { createProblem, problemInput, updateProblem } from '../services/problems';

export async function loadBank(): Promise<void> {
  let created = 0;
  let updated = 0;
  for (const b of allBankProblems) {
    // Same validation as POST /problems: the bank gets no special treatment.
    const p = problemInput.parse(toProblemInput(b));
    const existing = await pool.query<{ id: number }>('SELECT id FROM problems WHERE slug = $1', [
      p.slug,
    ]);
    if (existing.rows[0]) {
      await updateProblem(existing.rows[0].id, p);
      updated++;
    } else {
      await createProblem(p);
      created++;
    }
  }
  console.log(
    `problem bank: ${created} created, ${updated} updated (${allBankProblems.length} total)`,
  );
}
