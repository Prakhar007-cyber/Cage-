// Timing-stability demo submission for the "spin" problem: a fixed busy loop whose CPU time is
// tuned to sit close to the 1000 ms limit, then prints "done". Used by `cage stability`.
// Change SPIN to move it closer to or further from the limit.
#include <cstdio>
#ifndef SPIN
#define SPIN 600000000L
#endif
int main() {
  unsigned long long x = 88172645463325252ULL, acc = 0;
  for (long i = 0; i < SPIN; i++) { x ^= x << 13; x ^= x >> 7; x ^= x << 17; acc += x & 7; }
  if (acc == 42) printf("unlikely\n");
  printf("done\n");
}
