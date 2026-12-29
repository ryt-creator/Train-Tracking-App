// npm install ws && node server.js
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: process.env.PORT || 8080, maxPayload: 256 });

const RADIUS_M = 80, TTL_MS = 20000;
// Latest ping per open connection. No IDs, no history, no logging, memory only.
const pings = new Map();

// Anonymous rider status reports, shared with everyone and dropped after 20 minutes
const REPORT_TTL_MS = 20 * 60 * 1000;
const LINES = ['NS', 'AIR', 'BUS'];
const STATUSES = ['On Time', 'Minor Delay', 'Platform Crowded', 'Bus Delayed'];
let reports = [];

wss.on('connection', sock => {
  sock.on('error', () => {});
  sock.on('close', () => pings.delete(sock));
  sock.on('message', raw => {
    try {
      const m = JSON.parse(raw);
      const now = Date.now();

      if (m.type === 'report') {
        if (!LINES.includes(m.line) || !STATUSES.includes(m.status)) return;
        if (now - (sock.lastReport || 0) < 60000) return; // one per minute per connection
        sock.lastReport = now;
        reports = [...reports.slice(-99), { line: m.line, status: m.status, exp: now + REPORT_TTL_MS }];
        return;
      }

      const { mode, lat, lon, hdg, v } = m;
      if (!['train', 'bus'].includes(mode) || ![lat, lon, hdg, v].every(Number.isFinite)) return;
      if (lat < -26.4 || lat > -25.5 || lon < 27.8 || lon > 28.5 || v < 0 || v > 47) return;
      if (now - (pings.get(sock)?.t || 0) < 1000) return; // rate limit
      pings.set(sock, { mode, lat, lon, hdg, v, t: now });
    } catch {}
  });
});

function cluster(now) {
  const list = [];
  for (const [sock, p] of pings) {
    const age = (now - p.t) / 1000;
    if (age * 1000 > TTL_MS) { pings.delete(sock); continue; }
    // Move each ping forward to "now": at 160 km/h, 2 s is about 90 m
    const d = p.v * Math.min(age, 5), h = p.hdg * Math.PI / 180;
    list.push({ ...p, x: p.lon * 100000 + d * Math.sin(h), y: p.lat * 110760 + d * Math.cos(h) });
  }
  const same = (a, b) => a.mode === b.mode &&
    Math.hypot(a.x - b.x, a.y - b.y) <= RADIUS_M &&
    Math.abs(((a.hdg - b.hdg + 540) % 360) - 180) < 60; // not opposite directions

  const groups = [];
  for (const p of list) {
    // Join, and merge, every group that has a member within range
    const near = groups.filter(g => g.some(q => same(p, q)));
    const merged = [p, ...near.flat()];
    near.forEach(g => groups.splice(groups.indexOf(g), 1));
    groups.push(merged);
  }
  return groups.map(g => {
    const avg = key => g.reduce((sum, p) => sum + p[key], 0) / g.length;
    return {
      mode: g[0].mode, riders: g.length, kmh: Math.round(avg('v') * 3.6),
      lat: avg('y') / 110760, lon: avg('x') / 100000,
    };
  });
}

setInterval(() => {
  const vehicles = cluster(Date.now()); // also drops expired pings
  reports = reports.filter(r => r.exp > Date.now());
  const msg = JSON.stringify({ vehicles, viewers: wss.clients.size - pings.size, reports });
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}, 1000);

console.log(`Listening on port ${wss.options.port}`);
