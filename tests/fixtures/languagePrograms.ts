// A+B programs per verdict for the four compiled-or-VM languages added after the first three.
// Shared by tests/integration/languages.test.ts and the dashboard's expectations.
export const newLanguagePrograms: Record<string, Record<string, string>> = {
  java: {
    AC: 'import java.util.*;\npublic class Main { public static void main(String[] a) { Scanner s = new Scanner(System.in); long x = s.nextLong(), y = s.nextLong(); System.out.println(x + y); } }\n',
    WA: 'public class Main { public static void main(String[] a) { System.out.println(42); } }\n',
    TLE: 'public class Main { public static void main(String[] a) { long x = 0; while (true) { x++; if (x == -1) break; } System.out.println(x); } }\n',
    MLE: 'import java.util.*;\npublic class Main { public static void main(String[] a) { List<long[]> l = new ArrayList<>(); while (true) l.add(new long[1 << 20]); } }\n',
    RE: 'public class Main { public static void main(String[] a) { int[] x = new int[1]; System.out.println(x[5]); } }\n',
    CE: 'public class Main { public static void main(String[] a) { int x = "no"; } }\n',
  },
  go: {
    AC: 'package main\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\nfunc main() {\n\tr := bufio.NewReader(os.Stdin)\n\tvar a, b int64\n\tfmt.Fscan(r, &a, &b)\n\tfmt.Println(a + b)\n}\n',
    WA: 'package main\nimport "fmt"\nfunc main() { fmt.Println(42) }\n',
    TLE: 'package main\nimport "fmt"\nfunc main() { x := 0; for { x++; if x < 0 { break } }; fmt.Println(x) }\n',
    MLE: 'package main\nimport "fmt"\nfunc main() { var s [][]byte; for { b := make([]byte, 1<<20); for i := range b { b[i] = 1 }; s = append(s, b); if len(s) < 0 { fmt.Println(len(s)) } } }\n',
    RE: 'package main\nimport "fmt"\nfunc main() { var a []int; fmt.Println(a[3]) }\n',
    CE: 'package main\nfunc main() { x := }\n',
  },
  csharp: {
    AC: 'using System;\nclass Program { static void Main() { var p = Console.ReadLine().Split(); Console.WriteLine(long.Parse(p[0]) + long.Parse(p[1])); } }\n',
    WA: 'using System;\nclass Program { static void Main() { Console.WriteLine(42); } }\n',
    TLE: 'class Program { static void Main() { long x = 0; while (true) { x++; if (x == -1) break; } System.Console.WriteLine(x); } }\n',
    MLE: 'using System.Collections.Generic;\nclass Program { static void Main() { var l = new List<long[]>(); while (true) { var b = new long[1 << 17]; for (int i = 0; i < b.Length; i++) b[i] = i; l.Add(b); } } }\n',
    RE: 'class Program { static void Main() { int[] a = new int[1]; System.Console.WriteLine(a[5]); } }\n',
    CE: 'class Program { static void Main() { int x = "no"; } }\n',
  },
  rust: {
    AC: 'use std::io::*;\nfn main() { let mut s = String::new(); stdin().read_to_string(&mut s).unwrap(); let v: Vec<i64> = s.split_whitespace().map(|x| x.parse().unwrap()).collect(); println!("{}", v[0] + v[1]); }\n',
    WA: 'fn main() { println!("42"); }\n',
    // black_box: otherwise LLVM proves the loop's result and deletes it (it did: WA in 2 ms).
    TLE: 'fn main() { let mut x: u64 = 0; loop { x = std::hint::black_box(x.wrapping_add(1)); if x == 0 { break; } } println!("{}", x); }\n',
    MLE: 'fn main() { let mut v: Vec<Vec<u8>> = Vec::new(); loop { v.push(vec![1u8; 1 << 20]); if v.len() == usize::MAX { break; } } println!("{}", v.len()); }\n',
    RE: 'fn main() { let v: Vec<i32> = Vec::new(); let i = std::env::args().count() + 4; println!("{}", v[i]); }\n',
    CE: 'fn main() { let x: i32 = "no"; }\n',
  },
};
