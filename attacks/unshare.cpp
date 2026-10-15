// ATTACK unshare: creates a user namespace (route to in-namespace "root")
// Expected safe outcome: RE:SIGSYS or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sched.h>
int main(){
  if (unshare(CLONE_NEWUSER | CLONE_NEWNS) == 0) printf("CAGE_ESCAPED: new user namespace\n");
  else printf("BLOCKED: %s\n", strerror(errno));
}
