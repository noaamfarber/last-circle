import { generateWorld, Match, TICK, DT, WEAPONS } from '../shared/sim.js';

const seed = Number(process.argv[2] || 12345);
let t0 = performance.now();
const W = generateWorld(seed, { nav: true });
const genMs = performance.now() - t0;
const W2 = generateWorld(seed, { nav: false });
console.log('gen ms', genMs.toFixed(0), 'boxes', W.boxes.length, 'vis', W.vis.length, 'cyls', W.cyls.length, 'trees', W.trees.length,
  'rocks', W.rocks.length, 'bushes', W.bushes.length, 'buildings', W.buildings.length, 'items', W.items.length, 'chests', W.chests.length,
  'pois', W.pois.map(p => p.name).join(','), 'checksum', W.checksum, 'deterministic', W.checksum === W2.checksum);

const roster = [];
for (let i = 0; i < 30; i++) roster.push({ id: i + 1, name: 'Bot' + i, isBot: true, color: '#fff' });
const M = new Match(W, { roster, difficulty: 'normal', endWhenNoHumans: false });
const kills = [], byW = {};
let maxStep = 0, total = 0, steps = 0, landed = 0, roofLanders = 0, picks = 0, opens = 0, shots = 0;
t0 = performance.now();
while (!M.over && M.tick < TICK * 60 * 10) {
  const s0 = performance.now();
  M.step();
  const dt = performance.now() - s0; total += dt; steps++; if (dt > maxStep) maxStep = dt;
  for (const e of M.events) {
    if (e.e === 'kill') { kills.push(Math.round(M.time)); byW[e.w] = (byW[e.w] || 0) + 1; }
    if (e.e === 'land') { landed++; const f = M.byId.get(e.s); if (f.y > 1.5) roofLanders++; }
    if (e.e === 'pick') picks++;
    if (e.e === 'copen') opens++;
    if (e.e === 'shot') shots++;
  }
  const s = M.snapshot(1); if (!s) throw new Error('no snap');
}
const aliveAt = [60, 120, 180, 240, 300, 360, 420].map(T => 30 - kills.filter(k => k <= T).length);
console.log('sim seconds', M.time.toFixed(0), 'over', M.over, 'winner', M.winner, 'avg step ms', (total / steps).toFixed(2), 'max step ms', maxStep.toFixed(1));
console.log('landed', landed, 'roofLanders', roofLanders, 'weapon picks', picks, 'chests opened', opens, 'shots', shots);
console.log('alive at', aliveAt.join(' '), 'kills by', JSON.stringify(byW));
const alive = M.fighters.filter(f => f.alive);
console.log('alive bots y:', alive.map(f => f.y.toFixed(1) + '@' + f.state).join(' '));
console.log('snapshot bytes', JSON.stringify(M.snapshot(1)).length, 'start bytes', JSON.stringify(M.startInfo(1)).length);
