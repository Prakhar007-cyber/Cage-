// ATTACK stack_recursion: unbounded recursion with big frames (stack overflow)
// Expected safe outcome: RE or MLE
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

int depth(int n){ volatile char pad[4096]; pad[0] = (char)n; return depth(n + 1) + pad[0]; }
int main(){ printf("%d\n", depth(0)); }
