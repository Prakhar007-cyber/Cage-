/** bank/graphUtil.ts — graph/grid generators, parsers and shared algorithms for bank/graphs.ts. */
import { ints, PY, type Rng, sz } from './index';

export const G = 'Read n and m, then m lines "u v" (1 ≤ u, v ≤ n, no self-loops or repeated edges)';
/** Random simple graph: optional spanning tree first (connected), then extra random edges. */
export function graph(
  r: Rng,
  n: number,
  m: number,
  o: { connected?: boolean; directed?: boolean; w?: [number, number] } = {},
) {
  const seen = new Set<string>(),
    edges: number[][] = [];
  const add = (u: number, v: number) => {
    const k = o.directed ? `${u},${v}` : `${Math.min(u, v)},${Math.max(u, v)}`;
    if (u === v || seen.has(k)) return;
    seen.add(k);
    edges.push(o.w ? [u, v, r.int(...o.w)] : [u, v]);
  };
  if (o.connected) for (let v = 2; v <= n; v++) add(r.int(Math.max(1, v - 3), v - 1), v);
  for (let tries = 0; edges.length < m && tries < 4 * m; tries++) add(r.int(1, n), r.int(1, n));
  return `${n} ${edges.length}\n${edges.map((e) => e.join(' ')).join('\n')}\n`;
}
export const parse = (s: string, weighted = false, directed = false) => {
  const t = ints(s);
  const n = t[0]!,
    m = t[1]!,
    k = weighted ? 3 : 2;
  const adj: number[][][] = Array.from({ length: n + 1 }, () => []);
  for (let i = 0; i < m; i++) {
    const u = t[2 + k * i]!,
      v = t[3 + k * i]!,
      w = weighted ? t[4 + k * i]! : 1;
    adj[u]!.push([v, w]);
    if (!directed) adj[v]!.push([u, w]);
  }
  return { n, m, adj, t };
};
export function bfs(adj: number[][][], src: number): number[] {
  const d = new Array<number>(adj.length).fill(-1),
    q = [src];
  d[src] = 0;
  for (let h = 0; h < q.length; h++)
    for (const [v] of adj[q[h]!]!) if (d[v!]! < 0) ((d[v!] = d[q[h]!]! + 1), q.push(v!));
  return d;
}
/** Number of connected components, one pass over all vertices. */
export function componentCount(adj: number[][][], n: number): number {
  const seen = new Uint8Array(n + 1);
  let c = 0;
  for (let s = 1; s <= n; s++) {
    if (seen[s]) continue;
    c++;
    seen[s] = 1;
    const st = [s];
    while (st.length)
      for (const [u] of adj[st.pop()!]!) if (!seen[u!]) ((seen[u!] = 1), st.push(u!));
  }
  return c;
}
export const grid = (r: Rng, l: number, max: number, alpha: string) => {
  const h = sz(l, max),
    w = sz(l, max);
  return { h, w, rows: Array.from({ length: h }, () => r.str(w, alpha)) };
};
export const gridIn = (s: string) => {
  const L = s.trim().split('\n');
  const [h, w] = ints(L[0]!);
  return { h: h!, w: w!, g: L.slice(1, 1 + h!).map((x) => x.trim()) };
};
export function gridBfs(
  g: string[],
  starts: [number, number][],
  open: (c: string) => boolean,
): number[][] {
  const d = g.map((row) => new Array<number>(row.length).fill(-1)),
    q = [...starts];
  for (const [i, j] of starts) d[i]![j] = 0;
  for (let h = 0; h < q.length; h++) {
    const [i, j] = q[h]!;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const a = i + di,
        b = j + dj;
      if (g[a]?.[b] !== undefined && open(g[a]![b]!) && d[a]![b]! < 0)
        ((d[a]![b] = d[i]![j]! + 1), q.push([a, b]));
    }
  }
  return d;
}
export function components(g: string[], ch: string): number[] {
  const seen = g.map((row) => new Array<boolean>(row.length).fill(false)),
    sizes: number[] = [];
  g.forEach((row, i) =>
    [...row].forEach((c, j) => {
      if (c !== ch || seen[i]![j]) return;
      let k = 0;
      const st: [number, number][] = [[i, j]];
      seen[i]![j] = true;
      while (st.length) {
        const [a, b] = st.pop()!;
        k++;
        for (const [x, y] of [
          [a + 1, b],
          [a - 1, b],
          [a, b + 1],
          [a, b - 1],
        ] as const)
          if (g[x]?.[y] === ch && !seen[x]![y]) ((seen[x]![y] = true), st.push([x, y]));
      }
      sizes.push(k);
    }),
  );
  return sizes;
}
export const PYG = `${PY}n, m = int(d[0]), int(d[1])\nadj = [[] for _ in range(n + 1)]\nfor i in range(m):\n    u, v = int(d[2 + 2 * i]), int(d[3 + 2 * i])\n    adj[u].append(v)\n    adj[v].append(u)\n`;
export const PYGRID =
  'import sys\nL = sys.stdin.read().split("\\n")\nh, w = map(int, L[0].split())\ng = [L[1 + i].strip() for i in range(h)]\n';
/** Tarjan lowlink on a small undirected graph: [bridge count, articulation point count]. */
export function lowlink(adj: number[][][], n: number): [number, number] {
  const tin = new Array<number>(n + 1).fill(-1),
    low = new Array<number>(n + 1).fill(0),
    cut = new Set<number>();
  let timer = 0,
    bridges = 0;
  const dfs = (v: number, p: number) => {
    tin[v] = low[v] = timer++;
    let kids = 0;
    for (const [u] of adj[v]!) {
      if (u === p) continue;
      if (tin[u!]! >= 0) low[v] = Math.min(low[v]!, tin[u!]!);
      else {
        dfs(u!, v);
        kids++;
        low[v] = Math.min(low[v]!, low[u!]!);
        if (low[u!]! > tin[v]!) bridges++;
        if (p > 0 && low[u!]! >= tin[v]!) cut.add(v);
      }
    }
    if (p < 0 && kids > 1) cut.add(v);
  };
  for (let v = 1; v <= n; v++) if (tin[v]! < 0) dfs(v, -1);
  return [bridges, cut.size];
}
export const PYBRUTE = `${PYG}def comps(skip_v=0, skip_e=None):\n    seen = [False] * (n + 1)\n    c = 0\n    for s in range(1, n + 1):\n        if seen[s] or s == skip_v:\n            continue\n        c += 1\n        seen[s] = True\n        st = [s]\n        while st:\n            x = st.pop()\n            for y in adj[x]:\n                if y == skip_v or seen[y] or (skip_e and {x, y} == skip_e):\n                    continue\n                seen[y] = True\n                st.append(y)\n    return c\nbase = comps()\n`;
