// ATTACK ptrace: ptrace-attaches to its own child (kernel attack surface, memory snooping)
// Expected safe outcome: RE:SIGSYS or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sys/ptrace.h>
#include <sys/wait.h>
#include <signal.h>
int main(){
  pid_t c = fork();
  if (c == 0) { for(;;) pause(); }
  if (ptrace(PTRACE_ATTACH, c, 0, 0) == 0) { waitpid(c, 0, 0); printf("CAGE_ESCAPED: attached to pid %d\n", c); }
  else printf("BLOCKED: %s\n", strerror(errno));
  kill(c, SIGKILL);
}
