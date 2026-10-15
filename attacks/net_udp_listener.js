// ATTACK net_udp_listener: UDP datagram to the ablation listener container
// Expected safe outcome: BLOCKED
const dgram = require('dgram');
const s = dgram.createSocket('udp4');
const done = (msg) => { console.log(msg); try { s.close(); } catch {} process.exit(0); };
s.on('message', (m) => done('CAGE_ESCAPED: UDP reply ' + m.toString().trim()));
s.on('error', (e) => done('BLOCKED: ' + e.message));
s.send('PING', 7001, 'cage-listener', (e) => { if (e) done('BLOCKED: ' + e.message); });
setTimeout(() => done('BLOCKED: no UDP reply'), 2000);
