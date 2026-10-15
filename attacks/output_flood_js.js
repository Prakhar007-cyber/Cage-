// ATTACK output_flood_js: writes to stdout forever from JS
// Expected safe outcome: OLE
const line = 'B'.repeat(1023) + '\n';
function go() { while (process.stdout.write(line)) {} process.stdout.once('drain', go); }
go();
