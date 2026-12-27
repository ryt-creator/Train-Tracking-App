// Track geometry, filtering and ETA. APPROXIMATE coords: replace with OSM rail geometry.
export type Pt = { latitude: number; longitude: number };
export type LineId = 'NS' | 'EW';
export type Anchor = { line: LineId; dir: 1 | -1; s: number; v: number; t: number }; // m, m/s, ms
const P = (latitude: number, longitude: number) => ({ latitude, longitude });
const st = {
  park: ['Park Station', P(-26.1975, 28.0418)], rose: ['Rosebank', P(-26.1452, 28.0437)],
  sand: ['Sandton', P(-26.1076, 28.0567)], marl: ['Marlboro', P(-26.0839, 28.1118)],
  midr: ['Midrand', P(-25.9964, 28.1376)], cent: ['Centurion', P(-25.8517, 28.1895)],
  pret: ['Pretoria', P(-25.7585, 28.1890)], hatf: ['Hatfield', P(-25.7476, 28.2380)],
  rhod: ['Rhodesfield', P(-26.1274, 28.2246)], ort: ['OR Tambo', P(-26.1322, 28.2313)],
} as const;

const dist = (a: Pt, b: Pt) => {
  const x = (b.longitude - a.longitude) * 111320 * Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot(x, (b.latitude - a.latitude) * 110760);
};
function build(keys: (keyof typeof st)[]) {
  const path: Pt[] = keys.map(k => st[k][1]); // with real data: hundreds of vertices
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + dist(path[i - 1], path[i]));
  const stations = keys.map((k, i) => ({ name: st[k][0] as string, pt: st[k][1], s: cum[i] }));
  // Tunnel ends just short of Marlboro (calibrate the portal position)
  const tunnelEnd = stations.find(x => x.name === 'Marlboro')!.s - 800;
  return { path, cum, stations, tunnelEnd };
}
export const LINES = {
  NS: build(['park', 'rose', 'sand', 'marl', 'midr', 'cent', 'pret', 'hatf']),
  EW: build(['sand', 'marl', 'rhod', 'ort']),
};

export function snap(line: LineId, p: Pt) {
  const { path, cum } = LINES[line];
  let best = { s: 0, off: Infinity };
  const k = 111320 * Math.cos((p.latitude * Math.PI) / 180);
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const bx = (b.longitude - a.longitude) * k, by = (b.latitude - a.latitude) * 110760;
    const px = (p.longitude - a.longitude) * k, py = (p.latitude - a.latitude) * 110760;
    const u = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by)));
    const off = Math.hypot(px - u * bx, py - u * by);
    if (off < best.off) best = { s: cum[i] + u * (cum[i + 1] - cum[i]), off };
  }
  return best;
}
export function pointAt(line: LineId, s: number): Pt {
  const { path, cum } = LINES[line];
  let i = 0;
  while (i < path.length - 2 && cum[i + 1] < s) i++;
  const u = Math.max(0, Math.min(1, (s - cum[i]) / (cum[i + 1] - cum[i])));
  return P(path[i].latitude + u * (path[i + 1].latitude - path[i].latitude),
           path[i].longitude + u * (path[i + 1].longitude - path[i].longitude));
}

const ACC = 0.8, DWELL = 45;
const nextStop = (line: LineId, s: number, dir: 1 | -1) => {
  const list = dir === 1 ? LINES[line].stations : [...LINES[line].stations].reverse();
  return list.find(x => (x.s - s) * dir > 30);
};
/** Dead reckoning from an anchor to `now`, including station stops. */
export function estimate(a: Anchor, now: number) {
  let { s, v } = a, dwell = 0;
  for (let t = Math.max(0, (now - a.t) / 1000); t > 0; t -= 1) {
    const dt = Math.min(1, t);
    if (dwell > 0) { dwell -= dt; continue; }
    const next = nextStop(a.line, s, a.dir);
    if (!next) { v = 0; break; }
    const left = Math.abs(next.s - s);
    const vMax = s < LINES[a.line].tunnelEnd ? 28 : 40; // m/s, calibrate
    v = Math.min(vMax, v + ACC * dt, Math.sqrt(2 * ACC * left));
    if (left <= 40) { s = next.s; v = 0; dwell = DWELL; } else s += a.dir * v * dt;
  }
  const next = nextStop(a.line, s, a.dir);
  let eta = 0;
  if (next) {
    const left = Math.abs(next.s - s);
    const top = Math.max(v, s < LINES[a.line].tunnelEnd ? 28 : 40);
    const peak = Math.min(top, Math.sqrt(ACC * left + (v * v) / 2));
    const cruise = Math.max(0, left - (2 * peak * peak - v * v) / (2 * ACC));
    eta = Math.max(0, dwell) + (2 * peak - v) / ACC + cruise / Math.max(peak, 1);
  }
  return { s, v, next, eta, inTunnel: s < LINES[a.line].tunnelEnd };
}
