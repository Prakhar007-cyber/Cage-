/** bank/all.ts — every bank problem, in display order (math, arrays, strings, graphs, dp, misc). */
import type { BankProblem } from './index';
import { arrayProblems } from './arrays';
import { arrayProblems2 } from './arrays2';
import { dpProblems } from './dp';
import { graphProblems } from './graphs';
import { mathProblems } from './math';
import { miscProblems } from './misc';
import { stringProblems } from './strings';
import { stringProblems2 } from './strings2';

export const allBankProblems: BankProblem[] = [
  ...mathProblems,
  ...arrayProblems,
  ...arrayProblems2,
  ...stringProblems,
  ...stringProblems2,
  ...graphProblems,
  ...dpProblems,
  ...miscProblems,
];
