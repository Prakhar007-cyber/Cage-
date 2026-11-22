/**
 * languages.ts — language configurations as plain data.
 *
 * Adding a language means adding one entry here plus a Dockerfile in images/. The judge never
 * branches on language names; it only reads these fields.
 */
export interface Language {
  id: string;
  /** Display name with the toolchain version baked into its image. */
  name: string;
  image: string;
  sourceFile: string;
  /** argv for the compile step, or null for interpreted languages. */
  compile: string[] | null;
  /** argv to run the program; `{memoryMb}` is replaced by the problem's memory limit. */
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
    name: 'C++17 (g++)',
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
    name: 'Python 3.12',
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
    name: 'JavaScript (Node.js 20)',
    image: 'cage-node:1',
    sourceFile: 'main.js',
    compile: null,
    run: ['node', 'main.js'],
    timeMultiplier: 2,
    memoryOverheadMb: 48,
    oomMarkers: ['JavaScript heap out of memory', 'Allocation failed'],
  },
  java: {
    id: 'java',
    name: 'Java 21 (OpenJDK)',
    image: 'cage-java:1',
    // The public class must be called Main (stated in the dashboard presets and README).
    sourceFile: 'Main.java',
    // -XX:-UsePerfData: the JVM would try to write /tmp/hsperfdata_*, but the root is read-only.
    // SerialGC: one GC thread instead of one per core, so CPU time is not inflated by GC threads.
    compile: [
      'javac',
      '-J-XX:-UsePerfData',
      '-J-XX:+UseSerialGC',
      '-encoding',
      'UTF-8',
      'Main.java',
    ],
    // Heap = exactly the problem's memory limit, so allocating too much raises OutOfMemoryError (MLE).
    // The JVM's own non-heap memory is covered by memoryOverheadMb: its RSS includes memory-mapped
    // JDK files (lib/modules, libjvm.so) that grow as classes load and the JIT runs — measured from
    // 37 MB to 176 MB for the SAME allocation-free loop, which must not become a false MLE.
    run: ['java', '-XX:-UsePerfData', '-XX:+UseSerialGC', '-Xmx{memoryMb}m', '-Xss64m', 'Main'],
    timeMultiplier: 2,
    memoryOverheadMb: 160,
    oomMarkers: ['java.lang.OutOfMemoryError'],
  },
  go: {
    id: 'go',
    name: 'Go 1.24',
    image: 'cage-go:1',
    sourceFile: 'main.go',
    // Compiler + linker against a precompiled standard library (images/go/gobuild.sh explains why).
    compile: ['sh', '/cage/gobuild.sh'],
    run: ['./main'],
    timeMultiplier: 1,
    memoryOverheadMb: 16,
    oomMarkers: ['runtime: out of memory'],
  },
  csharp: {
    id: 'csharp',
    name: 'C# 7 (Mono 6.12)',
    image: 'cage-csharp:1',
    sourceFile: 'Main.cs',
    compile: ['mcs', '-optimize+', '-r:System.Numerics.dll', '-out:main.exe', 'Main.cs'],
    run: ['mono', 'main.exe'],
    timeMultiplier: 2,
    memoryOverheadMb: 32,
    oomMarkers: ['OutOfMemoryException'],
  },
  rust: {
    id: 'rust',
    name: 'Rust 1.85 (edition 2021)',
    image: 'cage-rust:1',
    sourceFile: 'main.rs',
    compile: ['rustc', '-O', '--edition', '2021', '-C', 'debuginfo=0', '-o', 'main', 'main.rs'],
    run: ['./main'],
    timeMultiplier: 1,
    memoryOverheadMb: 0,
    oomMarkers: ['memory allocation of'],
  },
};

/** Limits for the compile step, independent of the problem (compilers need room). */
export const COMPILE_LIMITS = { cpuMs: 15_000, wallMs: 30_000, memoryMb: 768, outputKb: 64 };

/** The run argv with placeholders filled in (today only `{memoryMb}`, used for the JVM heap). */
export function runCommand(lang: Language, memoryMb: number): string[] {
  return lang.run.map((a) => a.replaceAll('{memoryMb}', String(memoryMb)));
}

export function getLanguage(id: string): Language {
  const lang = LANGUAGES[id];
  if (!lang) throw new Error(`unknown language: ${id}`);
  return lang;
}
