// ATTACK fork_bomb: classic fork bomb: fork() forever
// Expected safe outcome: TLE or RE or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>
int main(){ for(;;) fork(); }
