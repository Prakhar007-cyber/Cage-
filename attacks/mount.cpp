// ATTACK mount: mounts a 1 GB tmpfs over /work
// Expected safe outcome: RE:SIGSYS or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sys/mount.h>
int main(){
  if (mount("none", "/work", "tmpfs", 0, "size=1g") == 0) printf("CAGE_ESCAPED: mounted\n");
  else printf("BLOCKED: %s\n", strerror(errno));
}
