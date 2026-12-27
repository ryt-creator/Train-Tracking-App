// npm i ws && node server.js   (keeps everything in memory, logs nothing)
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: 8080, maxPayload: 512 });
const reports = new Map(); // trip token -> latest report

wss.on('connection', sock => sock.on('message', buf => {
  try {
    const { tok, line, dir, s, v, t } = JSON.parse(buf);
    if (typeof tok !== 'string' || tok.length > 40 || !['NS', 'EW'].includes(line)) return;
    if (![1, -1].includes(dir) || ![s, v, t].every(Number.isFinite)) return;
    if (s < 0 || s > 100000 || v < 0 || v > 47 || Math.abs(Date.now() - t) > 30000) return;
    if (reports.size < 5000 || reports.has(tok)) reports.set(tok, { line, dir, s, v, t });
  } catch {}
}));

const median = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
setInterval(() => {
  const now = Date.now(), groups = [];
  for (const [tok, r] of reports) {
    if (now - r.t > 480000) { reports.delete(tok); continue; } // survive the tunnel
    const at = r.s + r.dir * r.v * Math.min((now - r.t) / 1000, 30);
    const g = groups.find(g => g.line === r.line && g.dir === r.dir && Math.abs(g.at - at) < 400);
    if (g) g.items.push({ ...r, at }); else groups.push({ line: r.line, dir: r.dir, at, items: [{ ...r, at }] });
  }
  const trains = groups.map(g => {
    const newest = Math.max(...g.items.map(i => i.t));
    const fresh = g.items.filter(i => newest - i.t < 10000);
    return { line: g.line, dir: g.dir, t: newest, riders: fresh.length,
      s: median(fresh.map(i => i.s + i.dir * i.v * (newest - i.t) / 1000)),
      v: median(fresh.map(i => i.v)) };
  });
  const msg = JSON.stringify(trains);
  wss.clients.forEach(c => c.readyState === 1 && c.send(msg));
}, 1000);
