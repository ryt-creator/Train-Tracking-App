import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { LINES, LineId, pointAt, estimate, Anchor } from './core';
import { WS_URL } from './telemetry';

const COLORS: Record<LineId, string> = { NS: '#0B3D6E', EW: '#B8862B' };

export default function TrainMap() {
  const [live, setLive] = useState<(Anchor & { riders: number })[]>([]);
  const [now, setNow] = useState(Date.now());
  const [demo] = useState<Anchor>(() => ({ line: 'NS', dir: 1, s: 0, v: 0, t: Date.now() }));

  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    ws.onmessage = e => setLive(JSON.parse(e.data));
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => { clearInterval(id); ws.close(); };
  }, []);

  const trains = live.length ? live : [{ ...demo, riders: 0 }];
  const states = trains.map(a => ({ a, e: estimate(a, now) }));
  const { a, e } = states[0]; // next step: tap a marker to select a train
  const eta = Math.round(e.eta);

  return (
    <View style={{ flex: 1 }}>
      <MapView style={{ flex: 1 }} initialRegion={{ latitude: -25.98, longitude: 28.14, latitudeDelta: 0.6, longitudeDelta: 0.45 }}>
        {(Object.keys(LINES) as LineId[]).map(id => (
          <Polyline key={id} coordinates={LINES[id].path} strokeColor={COLORS[id]} strokeWidth={5} />
        ))}
        {[...LINES.NS.stations, ...LINES.EW.stations.slice(2)].map(s => (
          <Marker key={s.name} coordinate={s.pt} title={s.name} pinColor="#B8862B" />
        ))}
        {states.map((x, i) => (
          <Marker key={`t${i}`} coordinate={pointAt(x.a.line, x.e.s)} anchor={{ x: 0.5, y: 0.5 }} zIndex={10}>
            <Text style={{ fontSize: 30 }}>🚆</Text>
          </Marker>
        ))}
      </MapView>
      <View style={styles.card}>
        <Text style={styles.status}>
          {live.length ? `${a.riders} rider(s) reporting` : 'Demo train, not live data'}
          {e.inTunnel ? '. In tunnel (estimated)' : '. Above ground'}
        </Text>
        <Text style={styles.speed}>{Math.round(e.v * 3.6)} km/h</Text>
        <Text style={styles.next}>
          {e.next ? `${e.next.name} in ${Math.floor(eta / 60)}:${String(eta % 60).padStart(2, '0')}` : 'At end of line'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 20, paddingBottom: 34, backgroundColor: '#0B1F3A' },
  status: { color: '#C9D4E3', fontSize: 14 },
  speed: { color: '#fff', fontSize: 48, fontWeight: '700', fontVariant: ['tabular-nums'] },
  next: { color: '#E6BE62', fontSize: 20, fontVariant: ['tabular-nums'] },
});
