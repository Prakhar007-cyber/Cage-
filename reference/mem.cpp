// Calibration probe (memory-bound): dependent random reads over a 64 MB array (cache-miss heavy).
// REFERENCE_MEM_MS in src/judge/timing.ts is defined as this program's CPU time on the reference machine.
#include <cstdio>
#include <vector>
int main() {
  const size_t n = 16u << 20;  // 16M uint32 = 64 MB
  std::vector<unsigned> next(n);
  unsigned long long s = 1;
  for (size_t i = 0; i < n; i++) { s = s * 6364136223846793005ULL + 1442695040888963407ULL; next[i] = (unsigned)(s >> 33) % n; }
  unsigned p = 0, acc = 0;
  for (long i = 0; i < 20000000L; i++) { p = next[p]; acc += p; }
  printf("%u\n", acc);
}
