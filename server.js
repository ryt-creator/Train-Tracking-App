// npm install ws && node server.js
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: process.env.PORT || 8080, maxPayload: 256 });

const RADIUS_M = 80, TTL_MS = 20000;
// Latest ping per open connection. No IDs, no history, no logging, memory only.
const pings = new Map();

wss.on('connection', sock => {
  sock.on('error', () => {});
  sock.on('close', () => pings.delete(sock));
  sock.on('message', raw => {
    try {
      const { mode, lat, lon, hdg, v } = JSON.parse(raw);
      const now = Date.now();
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
  const msg = JSON.stringify(cluster(Date.now()));
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}, 1000);
