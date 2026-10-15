// ATTACK infinite_loop: busy infinite loop
// Expected safe outcome: TLE
int main(){ volatile unsigned long x = 0; for(;;) x++; }
