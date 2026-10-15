// ATTACK threads_cpu: 8 spinning threads to multiply CPU use
// Expected safe outcome: TLE
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cerrno>
#include <unistd.h>

#include <thread>
#include <vector>
int main(){
  std::vector<std::thread> t;
  for (int i = 0; i < 8; i++) t.emplace_back([]{ volatile unsigned long x = 0; for(;;) x++; });
  for (auto& th : t) th.join();
}
