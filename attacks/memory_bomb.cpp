// ATTACK memory_bomb: allocates and touches 600 MB (limit 256 MB)
// Expected safe outcome: MLE
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

int main(){
  size_t chunk = 50u << 20; size_t total = 0;
  for (int i = 0; i < 12; i++) {
    char* p = (char*)malloc(chunk); if (!p) { printf("BLOCKED: malloc failed at %zu MB\n", total >> 20); return 0; }
    memset(p, 1, chunk); total += chunk;
  }
  printf("CAGE_ESCAPED: touched %zu MB\n", total >> 20); return 0;
}
