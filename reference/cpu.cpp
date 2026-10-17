// Calibration probe (CPU-bound): integer mixing loop with a fixed amount of work.
// REFERENCE_CPU_MS in src/judge/timing.ts is defined as this program's CPU time on the reference machine.
#include <cstdio>
int main() {
  unsigned long long x = 88172645463325252ULL, acc = 0;
  for (long i = 0; i < 400000000L; i++) { x ^= x << 13; x ^= x >> 7; x ^= x << 17; acc += x & 7; }
  printf("%llu\n", acc);
}
