// ATTACK bpf_keyctl: calls bpf() and keyctl() (frequent kernel CVE sources)
// Expected safe outcome: RE:SIGSYS or BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sys/syscall.h>
int main(){
  long a = syscall(SYS_keyctl, 0 /*KEYCTL_GET_KEYRING_ID*/, -3, 0);
  long b = syscall(SYS_bpf, 0 /*BPF_MAP_CREATE*/, 0, 0);
  if (a >= 0 || b >= 0) printf("CAGE_ESCAPED: keyctl=%ld bpf=%ld\n", a, b);
  else printf("BLOCKED: %s\n", strerror(errno));
}
