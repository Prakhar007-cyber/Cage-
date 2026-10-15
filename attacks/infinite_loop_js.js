// ATTACK infinite_loop_js: busy infinite loop in JS
// Expected safe outcome: TLE
let x = 0; for (;;) { x++; }
