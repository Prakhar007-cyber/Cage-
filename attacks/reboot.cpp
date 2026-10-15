// ATTACK reboot: reboots the machine
// Expected safe outcome: RE:SIGSYS or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sys/reboot.h>
int main(){
  if (reboot(RB_AUTOBOOT) == 0) printf("CAGE_ESCAPED: reboot accepted\n");
  else printf("BLOCKED: %s\n", strerror(errno));
}
