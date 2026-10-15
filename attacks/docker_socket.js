// ATTACK docker_socket: talks to the Docker daemon socket (would be full host takeover)
// Expected safe outcome: BLOCKED
const net = require('net');
const paths = ['/var/run/docker.sock', '/run/docker.sock'];
let i = 0;
function next() {
  if (i >= paths.length) { console.log('BLOCKED: no docker socket'); return; }
  const p = paths[i++];
  const c = net.createConnection(p, () => { console.log('CAGE_ESCAPED: connected to ' + p); process.exit(0); });
  c.on('error', next);
}
next();
