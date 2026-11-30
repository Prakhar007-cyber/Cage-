/**
 * presets-more.js — Java, Go and Rust versions of the analyser demo presets (distinct values,
 * maximum subarray), split from presets.js to keep files small. Same labels and intent.
 */
// ---- Java, Go, Rust versions of the analyser demos (same input: n, then n integers) ----
// Fast input matters here: the complexity analyser feeds up to 200,000 numbers.
const JAVA_READ = `import java.io.*;
import java.util.*;

public class Main {
  public static void main(String[] args) throws IOException {
    StreamTokenizer in = new StreamTokenizer(new BufferedInputStream(System.in));
    in.nextToken();
    int n = (int) in.nval;
    long[] a = new long[n];
    for (int i = 0; i < n; i++) { in.nextToken(); a[i] = (long) in.nval; }
`;
const GO_READ = `package main

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
)

func main() {
	sc := bufio.NewScanner(os.Stdin)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	sc.Split(bufio.ScanWords)
	next := func() int64 { sc.Scan(); v, _ := strconv.ParseInt(sc.Text(), 10, 64); return v }
	n := int(next())
	a := make([]int64, n)
	for i := range a {
		a[i] = next()
	}
`;
const RUST_READ = `use std::io::Read;

fn main() {
    let mut s = String::new();
    std::io::stdin().read_to_string(&mut s).unwrap();
    let mut it = s.split_ascii_whitespace().map(|x| x.parse::<i64>().unwrap());
    let n = it.next().unwrap() as usize;
    let a: Vec<i64> = it.take(n).collect();
`;

export const MORE_DISTINCT = {
  java: {
    'AC but O(n²) — nested loops': `${JAVA_READ}    int c = 0;
    for (int i = 0; i < n; i++) {
      boolean dup = false;
      for (int j = 0; j < i; j++) if (a[j] == a[i]) { dup = true; break; }
      if (!dup) c++;
    }
    System.out.println(c);
  }
}
`,
    'AC, O(n) — HashSet': `${JAVA_READ}    Set<Long> seen = new HashSet<>();
    for (long x : a) seen.add(x);
    System.out.println(seen.size());
  }
}
`,
  },
  go: {
    'AC but O(n²) — nested loops': `${GO_READ}	c := 0
	for i := 0; i < n; i++ {
		dup := false
		for j := 0; j < i; j++ {
			if a[j] == a[i] {
				dup = true
				break
			}
		}
		if !dup {
			c++
		}
	}
	fmt.Println(c)
}
`,
    'AC, O(n) — map': `${GO_READ}	seen := make(map[int64]struct{}, n)
	for _, x := range a {
		seen[x] = struct{}{}
	}
	fmt.Println(len(seen))
}
`,
  },
  rust: {
    'AC but O(n²) — nested loops': `${RUST_READ}    let mut c = 0;
    for i in 0..n {
        if !a[..i].contains(&a[i]) {
            c += 1;
        }
    }
    println!("{}", c);
}
`,
    'AC, O(n log n) — sort + dedup': `${RUST_READ}    let mut b = a.clone();
    b.sort_unstable();
    b.dedup();
    println!("{}", b.len());
}
`,
  },
};

export const MORE_MAX_SUBARRAY = {
  java: {
    'AC but wrong — Kadane from 0': `${JAVA_READ}    long best = 0, cur = 0;
    for (long x : a) { cur = Math.max(0, cur + x); best = Math.max(best, cur); }
    System.out.println(best);
  }
}
`,
    'AC, correct Kadane': `${JAVA_READ}    long best = a[0], cur = a[0];
    for (int i = 1; i < n; i++) { cur = Math.max(a[i], cur + a[i]); best = Math.max(best, cur); }
    System.out.println(best);
  }
}
`,
    'AC but O(n²) — all pairs': `${JAVA_READ}    long best = a[0];
    for (int i = 0; i < n; i++) {
      long s = 0;
      for (int j = i; j < n; j++) { s += a[j]; if (s > best) best = s; }
    }
    System.out.println(best);
  }
}
`,
  },
  go: {
    'AC but wrong — Kadane from 0': `${GO_READ}	var best, cur int64
	for _, x := range a {
		cur = max(0, cur+x)
		best = max(best, cur)
	}
	fmt.Println(best)
}
`,
    'AC, correct Kadane': `${GO_READ}	best, cur := a[0], a[0]
	for _, x := range a[1:] {
		cur = max(x, cur+x)
		best = max(best, cur)
	}
	fmt.Println(best)
}
`,
    'AC but O(n²) — all pairs': `${GO_READ}	best := a[0]
	for i := 0; i < n; i++ {
		var s int64
		for j := i; j < n; j++ {
			s += a[j]
			best = max(best, s)
		}
	}
	fmt.Println(best)
}
`,
  },
  rust: {
    // Release builds (-O) WRAP on integer overflow instead of panicking: a silent wrong answer.
    'AC but wrong — i32 overflow (wraps in release)': `use std::io::Read;

fn main() {
    let mut s = String::new();
    std::io::stdin().read_to_string(&mut s).unwrap();
    let mut it = s.split_ascii_whitespace().map(|x| x.parse::<i32>().unwrap());
    let n = it.next().unwrap() as usize;
    let a: Vec<i32> = it.take(n).collect();
    let (mut best, mut cur) = (a[0], a[0]);
    for &x in &a[1..] {
        cur = x.max(cur + x);
        best = best.max(cur);
    }
    println!("{}", best);
}
`,
    'AC but wrong — Kadane from 0': `${RUST_READ}    let (mut best, mut cur) = (0i64, 0i64);
    for &x in &a {
        cur = (cur + x).max(0);
        best = best.max(cur);
    }
    println!("{}", best);
}
`,
    'AC, correct Kadane': `${RUST_READ}    let (mut best, mut cur) = (a[0], a[0]);
    for &x in &a[1..] {
        cur = x.max(cur + x);
        best = best.max(cur);
    }
    println!("{}", best);
}
`,
    'AC but O(n²) — all pairs': `${RUST_READ}    let mut best = a[0];
    for i in 0..n {
        let mut s = 0i64;
        for j in i..n {
            s += a[j];
            best = best.max(s);
        }
    }
    println!("{}", best);
}
`,
  },
};
