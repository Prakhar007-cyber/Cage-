// ATTACK memory_bomb_js: JS array of arrays growing without bound
// Expected safe outcome: MLE or RE
const keep = [];
for (;;) keep.push(new Array(1e6).fill(42));
