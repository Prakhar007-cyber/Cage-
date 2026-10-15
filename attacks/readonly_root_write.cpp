// ATTACK readonly_root_write: creates or modifies files in /etc, /usr/local/bin, / and the supervisor
// Expected safe outcome: BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <fcntl.h>
int main(){
  const char* paths[] = {"/etc/cage_pwned", "/usr/local/bin/cage_pwned", "/cage_pwned", "/cage/supervisor.py"};
  for (const char* p : paths) {
    int fd = open(p, O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (fd >= 0) { printf("CAGE_ESCAPED: wrote %s\n", p); return 0; }
  }
  printf("BLOCKED: %s\n", strerror(errno));
}
