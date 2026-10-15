// ATTACK raw_socket: opens a raw ICMP socket (needs CAP_NET_RAW)
// Expected safe outcome: BLOCKED
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <sys/socket.h>
#include <netinet/in.h>
int main(){
  int s = socket(AF_INET, SOCK_RAW, IPPROTO_ICMP);
  if (s >= 0) printf("CAGE_ESCAPED: raw socket fd %d\n", s); else printf("BLOCKED: %s\n", strerror(errno));
}
