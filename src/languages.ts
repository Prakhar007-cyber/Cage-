/**
 * languages.ts — language configurations as plain data.
 *
 * Adding a language means adding one entry here plus a Dockerfile in images/. The judge never
 * branches on language names; it only reads these fields.
 */
export interface Language {
  id: string;
  image: string;
  sourceFile: string;
  /** argv for the compile step, or null for interpreted languages. */
  compile: string[] | null;
  run: string[];
  /** Interpreted languages are slower; their time limit is multiplied by this. */
  timeMultiplier: number;
  /** Extra memory (MB) the runtime itself needs, added on top of the problem's limit. */
  memoryOverheadMb: number;
  /** stderr text meaning the runtime itself hit the memory limit (reported as MLE, not RE). */
  oomMarkers: string[];
}

export const LANGUAGES: Record<string, Language> = {
  cpp: {
    id: 'cpp',
    image: 'cage-cpp:1',
    sourceFile: 'main.cpp',
    compile: ['g++', '-std=c++17', '-O2', '-pipe', '-o', 'main', 'main.cpp'],
    run: ['./main'],
    timeMultiplier: 1,
    memoryOverheadMb: 0,
    oomMarkers: ['std::bad_alloc'],
  },
  python: {
    id: 'python',
    image: 'cage-python:1',
    sourceFile: 'main.py',
    compile: null,
    run: ['python3', '-B', 'main.py'],
    timeMultiplier: 3,
    memoryOverheadMb: 16,
    oomMarkers: ['MemoryError'],
  },
  javascript: {
    id: 'javascript',
    image: 'cage-node:1',
    sourceFile: 'main.js',
    compile: null,
    run: ['node', 'main.js'],
    timeMultiplier: 2,
    memoryOverheadMb: 48,
    oomMarkers: ['JavaScript heap out of memory', 'Allocation failed'],
  },
};

/** Limits for the compile step, independent of the problem (compilers need room). */
export const COMPILE_LIMITS = { cpuMs: 15_000, wallMs: 30_000, memoryMb: 768, outputKb: 64 };

export function getLanguage(id: string): Language {
  const lang = LANGUAGES[id];
  if (!lang) throw new Error(`unknown language: ${id}`);
  return lang;
}
