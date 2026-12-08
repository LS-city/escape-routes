(() => {
'use strict';
const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const MI = 1609.344;
const fmtDist = m => m / MI < 0.1 ? Math.round(m * 3.28084 / 10) * 10 + ' ft' : (m / MI).toFixed(1) + ' mi';
const fmtMin = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' m'; };
const r5 = n => Math.round(n * 1e5) / 1e5;
const ll = a => L.latLng(a[0], a[1]);
const arr = p => [r5(p.lat), r5(p.lng)];

/* ---------- map ---------- */
const view = LS.get('er_view', null);
const map = L.map('map', { zoomControl: false }).setView(view ? view.c : [40.7128, -74.006], view ? view.z : 13);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);
map.on('moveend', () => { const c = map.getCenter(); LS.set('er_view', { c: [r5(c.lat), r5(c.lng)], z: map.getZoom() }); });

const usualLine = L.polyline([], { color: '#a99bbd', weight: 5, opacity: .85, dashArray: '8 10', interactive: false }).addTo(map);
const glow = L.polyline([], { color: '#ff3d9a', weight: 16, opacity: .22, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(map);
const yours = L.polyline([], { color: '#ff3d9a', weight: 5, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(map);
const wpLayer = L.layerGroup().addTo(map);
const pinIcon = cls => L.divIcon({ className: '', html: `<div class="pin ${cls}"></div>`, iconSize: [22, 22], iconAnchor: [11, 26] });
const wpIcon = n => L.divIcon({ className: '', html: `<div class="wp">${n}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });

/* ---------- state ---------- */
let start = null, dest = null, pts = [], drawn = false, mode = 'dest';
let lastFixAt = 0, lastLostSay = 0;
let me = null, meM = null, meAcc = null, watchId = null, firstFix = true;
let usual = null, snapped = null, snapDur = null, guide = null, driving = false, loadedSaved = false;
let startM = null, destM = null, routes = LS.get('er_routes', []);
const snapBox = $('snap');

/* ---------- helpers ---------- */
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2800); }
const full = () => [start, ...pts, dest].filter(Boolean);
const line = () => (snapBox.checked && snapped) ? snapped : full();
const length = a => a.slice(1).reduce((s, p, i) => s + map.distance(a[i], p), 0);

const HINTS = {
  start: 'Tap the map where your route starts.',
  dest: 'Search above, or tap the map to set your destination.',
  tap: 'Tap the map to drop waypoints. Drag a dot to move it.',
  draw: 'Drag your finger along the way you go. Map is locked while drawing.'
};
function setMode(m) {
  mode = m;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  if (m === 'draw') { map.dragging.disable(); document.body.classList.add('map-drawing'); }
  else { map.dragging.enable(); document.body.classList.remove('map-drawing'); }
  $('hint').textContent = HINTS[m];
}

function show(id) {
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== id);
  $('sheet').classList.remove('min');
}

/* ---------- render ---------- */
function render() {
  const f = full();
  const ln = f.length > 1 && (pts.length || snapped) ? line() : (f.length > 1 ? f : []);
  yours.setLatLngs(ln); glow.setLatLngs(ln);
  wpLayer.clearLayers();
  if (!drawn) pts.forEach((p, i) => {
    L.marker(p, { icon: wpIcon(i + 1), draggable: true }).addTo(wpLayer)
      .on('dragend', e => { pts[i] = e.target.getLatLng(); changed(false); });
  });
  if (start) {
    if (startM) startM.setLatLng(start);
    else startM = L.marker(start, { icon: pinIcon('start'), draggable: true, zIndexOffset: 500 }).addTo(map)
      .on('dragend', e => { start = e.target.getLatLng(); changed(true); });
  } else if (startM) { map.removeLayer(startM); startM = null; }
  if (dest) {
    if (destM) destM.setLatLng(dest);
    else destM = L.marker(dest, { icon: pinIcon('dest'), draggable: true, zIndexOffset: 500 }).addTo(map)
      .on('dragend', e => { dest = e.target.getLatLng(); changed(true); });
  } else if (destM) { map.removeLayer(destM); destM = null; }
  usualLine.setLatLngs(usual ? usual.coords : []);
  stats();
}

function yourTime() {
  const d = length(line());
  if (snapBox.checked && snapped && snapDur) return snapDur;
  const speed = usual && usual.dur ? usual.dist / usual.dur : 11; // m/s, about 25 mph
  return d / speed;
}
function stats() {
  const hasEnds = start && dest;
  $('sUsual').textContent = usual ? fmtMin(usual.dur) : hasEnds ? (navigator.onLine ? '…' : 'No signal') : '–';
  $('sUsualL').textContent = usual ? `Usual · ${fmtDist(usual.dist)}` : 'Usual route';
  const box = $('saveStat');
  if (hasEnds && (pts.length || snapped)) {
    const t = yourTime();
    $('sYours').textContent = fmtMin(t);
    $('sYoursL').textContent = `Yours · ${fmtDist(length(line()))}${usual || (snapBox.checked && snapDur) ? '' : ' (est.)'}`;
    if (usual) {
      const diff = usual.dur - t;
      $('sSaved').textContent = diff >= 60 ? Math.round(diff / 60) + ' min' : diff > -60 ? 'About same' : '+' + Math.round(-diff / 60) + ' min';
      box.classList.toggle('win', diff >= 60);
    } else { $('sSaved').textContent = '–'; box.classList.remove('win'); }
  } else { $('sYours').textContent = '–'; $('sYoursL').textContent = 'Your route'; $('sSaved').textContent = '–'; box.classList.remove('win'); }
}

/* ---------- routing (OSRM) ---------- */
let tU, tS, usualReq = 0, snapReq = 0;
function changed(endpoints) {
  snapped = null; snapDur = null; guide = null;
  render();
  if (endpoints) { clearTimeout(tU); tU = setTimeout(fetchUsual, 400); }
  clearTimeout(tS); if (snapBox.checked) tS = setTimeout(fetchSnap, 500);
}
async function osrm(points, steps) {
  const coords = points.map(p => `${r5(p.lng)},${r5(p.lat)}`).join(';');
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=${steps ? 'true' : 'false'}`);
  const j = await r.json();
  if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error('no route');
  const rt = j.routes[0];
  const out = { dist: rt.distance, dur: rt.duration, coords: rt.geometry.coordinates.map(c => L.latLng(c[1], c[0])) };
  if (steps) out.steps = rt.legs.flatMap(l => l.steps).filter(s => s.maneuver.type !== 'depart')
    .filter((s, i, a) => s.maneuver.type !== 'arrive' || i === a.length - 1)
    .map(s => ({ type: s.maneuver.type, modifier: s.maneuver.modifier || '', name: s.name || '', loc: L.latLng(s.maneuver.location[1], s.maneuver.location[0]) }));
  return out;
}
async function fetchUsual() {
  if (!(start && dest)) { usual = null; render(); return; }
  const id = ++usualReq;
  try { const u = await osrm([start, dest]); if (id === usualReq) usual = u; }
  catch (e) { if (id === usualReq) usual = null; }
  render();
}
async function fetchSnap() {
  const f = full();
  if (!snapBox.checked || f.length < 2) { snapped = null; render(); return; }
  let s = f;
  if (s.length > 25) { const k = (f.length - 1) / 24; s = Array.from({ length: 25 }, (_, i) => f[Math.round(i * k)]); }
  const id = ++snapReq;
  try { const r = await osrm(s, true); if (id === snapReq) { snapped = r.coords; snapDur = r.dur; guide = r.steps; } }
  catch (e) { if (id === snapReq) toast('Couldn\'t snap to roads right now'); }
  render();
}
snapBox.addEventListener('change', () => { if (snapBox.checked) fetchSnap(); else { snapped = null; snapDur = null; guide = null; render(); } });

/* ---------- map taps ---------- */
map.on('click', e => {
  const p = e.latlng;
  if (mode === 'start') { start = p; changed(true); setMode(dest ? 'tap' : 'dest'); return; }
  if (mode === 'dest') {
    dest = p; if (!start && me) start = L.latLng(me.lat, me.lng);
    changed(true); setMode(start ? 'tap' : 'start'); return;
  }
  if (mode === 'tap') {
    if (!start) { if (me) start = L.latLng(me.lat, me.lng); else { start = p; changed(true); toast('Start set. Now tap waypoints.'); return; } }
    if (drawn) { pts = []; drawn = false; }
    const route = full();
    let best = pts.length, cost = Infinity;
    if (dest) for (let i = 0; i < route.length - 1; i++) {
      const c = map.distance(route[i], p) + map.distance(p, route[i + 1]) - map.distance(route[i], route[i + 1]);
      if (c < cost) { cost = c; best = i; }
    }
    pts.splice(best, 0, p);
    changed(false);
  }
});

/* ---------- drawing ---------- */
const box = map.getContainer();
let drawingNow = false, lastCP = null;
box.addEventListener('pointerdown', e => {
  if (mode !== 'draw' || (e.button && e.button > 0)) return;
  if (e.target.closest('.leaflet-marker-icon,.leaflet-control')) return;
  e.preventDefault(); e.stopPropagation();
  drawingNow = true;
  try { box.setPointerCapture(e.pointerId); } catch (_) {}
  lastCP = map.mouseEventToContainerPoint(e);
  pts = [map.containerPointToLatLng(lastCP)]; drawn = true; snapped = null;
  render();
}, { passive: false });
box.addEventListener('pointermove', e => {
  if (!drawingNow) return;
  e.preventDefault();
  const cp = map.mouseEventToContainerPoint(e);
  if (cp.distanceTo(lastCP) >= 6 && pts.length < 600) {
    pts.push(map.containerPointToLatLng(cp)); lastCP = cp;
    const ln = [start, ...pts].filter(Boolean);
    yours.setLatLngs(ln); glow.setLatLngs(ln);
  }
}, { passive: false });
function endDraw() {
  if (!drawingNow) return;
  drawingNow = false;
  if (pts.length < 3) { pts = []; drawn = false; render(); toast('Too short. Drag a longer line.'); return; }
  if (pts.length > 300) { const k = (pts.length - 1) / 299; pts = Array.from({ length: 300 }, (_, i) => pts[Math.round(i * k)]); }
  if (!start) start = me ? L.latLng(me.lat, me.lng) : pts[0];
  if (!dest) dest = pts[pts.length - 1];
  changed(true);
  $('hint').textContent = 'Route drawn. Save it, or draw again to redo.';
}
box.addEventListener('pointerup', endDraw);
box.addEventListener('pointercancel', endDraw);

document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('undoBtn').addEventListener('click', () => { if (drawn) { pts = []; drawn = false; } else pts.pop(); changed(false); });
$('clearBtn').addEventListener('click', () => {
  loadedSaved = false;
  start = dest = null; pts = []; drawn = false; usual = null; snapped = null; usualReq++; snapReq++;
  render(); setMode('dest');
});

/* ---------- search (Nominatim) ---------- */
$('searchForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('searchInput').value.trim(), res = $('results');
  if (!q) return;
  $('searchInput').blur();
  res.hidden = false; res.textContent = 'Searching…';
  const b = map.getBounds();
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}&viewbox=${b.getWest()},${b.getNorth()},${b.getEast()},${b.getSouth()}`);
    const j = await r.json();
    res.textContent = '';
    if (!j.length) { res.textContent = 'No places found. Try a fuller address.'; setTimeout(() => res.hidden = true, 2500); return; }
    j.forEach(pl => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = pl.display_name;
      btn.addEventListener('click', () => {
        dest = L.latLng(+pl.lat, +pl.lon);
        if (!start && me) start = L.latLng(me.lat, me.lng);
        res.hidden = true; $('searchInput').value = '';
        changed(true);
        map.fitBounds(L.latLngBounds(full()).pad(0.25), { maxZoom: 16 });
        setMode(start ? 'tap' : 'start');
      });
      res.appendChild(btn);
    });
  } catch (err) { res.textContent = navigator.onLine ? 'Search failed. Try again.' : 'Search needs signal.'; setTimeout(() => res.hidden = true, 2500); }
});
document.addEventListener('click', e => { if (!e.target.closest('.top')) $('results').hidden = true; });

/* ---------- GPS ---------- */
function startGPS() {
  if (!('geolocation' in navigator)) { toast('GPS isn\'t available on this device'); return; }
  if (watchId !== null) return;
  watchId = navigator.geolocation.watchPosition(p => {
    me = L.latLng(p.coords.latitude, p.coords.longitude); lastFixAt = Date.now();
    const acc = Math.min(p.coords.accuracy || 30, 500);
    if (!meM) {
      meM = L.marker(me, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
      meAcc = L.circle(me, { radius: acc, color: '#5aa8ff', weight: 1, fillOpacity: .08, interactive: false }).addTo(map);
    } else { meM.setLatLng(me); meAcc.setLatLng(me).setRadius(acc); }
    if (firstFix) { firstFix = false; if (!start && !dest) map.setView(me, 16); }
    if (driving) { map.panTo(me, { animate: true }); driveTick(); }
  }, err => {
    if (err.code === 1) { if (watchId !== null) navigator.geolocation.clearWatch(watchId); watchId = null; }
    const now = Date.now();
    if (driving && err.code !== 1 && now - lastFixAt > 15000 && now - lastLostSay > 60000) { lastLostSay = now; say('gps_lost', 'GPS signal lost'); }
    if (err.code !== 1 && !firstFix) return;
    toast(err.code === 1 ? 'Location is blocked. Allow it in your browser settings.' : 'Can\'t find your location yet.');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
$('locateBtn').addEventListener('click', () => {
  startGPS();
  if (me) map.setView(me, Math.max(map.getZoom(), 16)); else toast('Finding you…');
});

/* ---------- drive mode ---------- */
let passed = new Set(), arrived = false, near = false, lastStreet = { at: 0, pos: null };
let stepIdx = 0, said = new Set(), offSince = 0, offState = 'on', wayBackReq = 0;
const wayBack = L.polyline([], { color: '#2fe0c4', weight: 5, dashArray: '2 10', lineCap: 'round', interactive: false }).addTo(map);
const say = (code, plain) => window.Voice.say(code, plain);
function nearest(lineLL, p) {
  const z = 18, P = map.project(p, z);
  let best = { d: Infinity, i: 0, pt: lineLL[0] };
  for (let i = 0; i < lineLL.length - 1; i++) {
    const a = map.project(lineLL[i], z), b = map.project(lineLL[i + 1], z);
    const c = L.LineUtil.closestPointOnSegment(P, a, b);
    const d = c.distanceTo(P);
    if (d < best.d) best = { d, i, pt: map.unproject(c, z) };
  }
  return best;
}
async function streetName() {
  if (!me || !navigator.onLine) return;
  const now = Date.now();
  if (now - lastStreet.at < 20000 && lastStreet.pos && map.distance(lastStreet.pos, me) < 80) return;
  lastStreet = { at: now, pos: me };
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${me.lat}&lon=${me.lng}`);
    const j = await r.json();
    const a = j.address || {};
    const name = a.road || a.pedestrian || a.footway || a.path || j.name;
    if (name) $('street').textContent = name;
  } catch (e) {}
}
/* which Pufintom line fits a turn, 'soon' (about 500 ft out) or 'now' */
function stepCode(s, phase) {
  const m = s.modifier, t = s.type, side = m.includes('left') ? 'left' : m.includes('right') ? 'right' : '';
  if (t === 'arrive') return phase === 'soon' ? 'arrive_500' : (side ? 'arrive_' + side : 'arrive_b');
  if (m === 'uturn') return phase === 'now' ? 'uturn' : null;
  if (t === 'roundabout' || t === 'rotary' || t === 'roundabout turn') return phase === 'soon' ? 'roundabout' : null;
  if (t === 'merge') return phase === 'now' ? 'merge' : null;
  if (t === 'off ramp') return phase === 'soon' ? 'exit_ramp' : null;
  if (t === 'fork' || t === 'on ramp') return side && phase === 'soon' ? 'keep_' + side : null;
  if (t === 'new name' || (t === 'continue' && !side) || !side) return null;
  if (m.startsWith('slight')) return phase === 'now' ? 'slight_' + side : null;
  if (m.startsWith('sharp')) return phase === 'soon' ? 'sharp_' + side : null;
  return phase === 'soon' ? `turn_${side}_500` : `turn_${side}_now`;
}
function stepText(s) {
  if (s.type === 'arrive') return 'Arrive at your destination';
  const onto = s.name ? ` onto ${s.name}` : '';
  if (s.modifier === 'uturn') return 'Make a U-turn' + onto;
  if (s.type === 'roundabout' || s.type === 'rotary') return 'Take the roundabout' + onto;
  if (s.type === 'merge') return 'Merge' + onto;
  if (s.modifier && s.modifier !== 'straight') return `Turn ${s.modifier}${onto}`;
  return 'Continue' + onto;
}
async function showWayBack(target) {
  const id = ++wayBackReq;
  try { const r = await osrm([me, target]); if (id === wayBackReq && offState !== 'on') wayBack.setLatLngs(r.coords); }
  catch (e) { if (id === wayBackReq && offState !== 'on') wayBack.setLatLngs([me, target]); }
}
function driveTick() {
  if (!driving || !me) return;
  const ln = line();
  if (ln.length < 2) return;
  const n = nearest(ln, me);
  const off = map.distance(me, n.pt);
  let rem = map.distance(n.pt, ln[n.i + 1]);
  for (let i = n.i + 1; i < ln.length - 1; i++) rem += map.distance(ln[i], ln[i + 1]);
  $('dLeft').textContent = fmtDist(rem);

  /* turn-by-turn (snapped routes) */
  if (guide && guide.length) {
    while (stepIdx < guide.length - 1 && map.distance(me, guide[stepIdx + 1].loc) < map.distance(me, guide[stepIdx].loc) && map.distance(me, guide[stepIdx].loc) > 60) stepIdx++;
    const s = guide[stepIdx];
    if (s) {
      const d = map.distance(me, s.loc);
      $('dNextLbl').textContent = stepText(s);
      $('dNext').textContent = fmtDist(d);
      if (d < 180 && d >= 40 && !said.has(stepIdx + 's')) { said.add(stepIdx + 's'); const c = stepCode(s, 'soon'); if (c) say(c, 'In 500 feet, ' + stepText(s).toLowerCase()); }
      if (d < 40 && !said.has(stepIdx + 'n')) { said.add(stepIdx + 'n'); const c = stepCode(s, 'now'); if (c && s.type !== 'arrive') say(c, stepText(s)); if (stepIdx < guide.length - 1) stepIdx++; }
    }
  } else if (!drawn && pts.length) {
    const j = pts.findIndex((_, i) => !passed.has(i));
    $('dNextLbl').textContent = j >= 0 ? `Next waypoint ${j + 1}` : 'Waypoints';
    $('dNext').textContent = j >= 0 ? fmtDist(map.distance(me, pts[j])) : 'All passed';
  } else {
    $('dNextLbl').textContent = 'Route';
    $('dNext').textContent = off > 60 ? 'Off route' : 'On route';
  }
  pts.forEach((p, i) => { if (!drawn && !passed.has(i) && map.distance(me, p) < 40) { passed.add(i); say('waypoint_reached', `Waypoint ${i + 1} reached`); } });

  /* missed turn: Pufintom laughs, then shows the way back */
  const now = Date.now();
  if (off > 60) {
    if (offState === 'on') { offState = 'pending'; offSince = now; }
    else if (offState === 'pending' && now - offSince > 4000) { offState = 'laughed'; offSince = now; say('missed_turn', 'You are off your route'); }
    else if (offState === 'laughed' && now - offSince > 7000) { offState = 'rerouted'; say('reroute', 'Follow the teal line back to your route'); showWayBack(ln[Math.min(n.i + 1, ln.length - 1)]); }
  } else if (off < 35 && offState !== 'on') {
    if (offState === 'rerouted' || offState === 'laughed') say('back_on_route', 'Back on route');
    offState = 'on'; wayBackReq++; wayBack.setLatLngs([]);
  }
  $('offRoute').hidden = offState === 'on' || offState === 'pending';

  const toEnd = map.distance(me, dest);
  if (!near && toEnd < 160 && toEnd >= 40) { near = true; say('arrive_500', 'Your destination is in 500 feet'); }
  if (!arrived && toEnd < 40) {
    arrived = true;
    const last = guide && guide[guide.length - 1];
    say(last && last.type === 'arrive' ? stepCode(last, 'now') : 'arrive_b', 'You have arrived');
    toast('You made it.');
  }
  streetName();
}
$('driveBtn').addEventListener('click', () => {
  if (!(start && dest) || !(pts.length || snapped)) { toast('Set a destination and add waypoints or draw a route first.'); return; }
  startGPS();
  driving = true; passed = new Set(); arrived = false; near = false; stepIdx = 0; said = new Set(); offState = 'on'; wayBack.setLatLngs([]);
  document.body.classList.add('driving');
  $('street').textContent = 'Finding your street…';
  $('voiceSel').value = window.Voice.mode;
  show('vDrive');
  if (me) { map.setView(me, 17); driveTick(); } else toast('Waiting for GPS…');
  say(loadedSaved ? 'start_saved' : 'start_route', 'Starting your route');
  if (!guide && !drawn) setTimeout(() => toast('Tip: turn on Snap to roads for turn-by-turn directions.'), 1500);
  if (usual && usual.dur - yourTime() >= 60) setTimeout(() => { if (driving) say('time_saved', `This route saves about ${Math.round((usual.dur - yourTime()) / 60)} minutes`); }, 5500);
});
$('endBtn').addEventListener('click', () => {
  driving = false; wayBackReq++; wayBack.setLatLngs([]);
  document.body.classList.remove('driving');
  say('goodbye', 'Navigation ended');
  show('vBuild');
});
$('voiceSel').addEventListener('change', e => { window.Voice.setMode(e.target.value); if (e.target.value !== 'off') say('start_route_b', 'Voice on'); });

/* ---------- save / routes ---------- */
const TAGS = ['Shortcut', 'Avoids traffic', 'Back road', 'Well lit', 'Parking lot cut'];
let picked = new Set();
function drawTags() {
  $('tags').innerHTML = '';
  TAGS.forEach(t => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = t; b.className = picked.has(t) ? 'on' : '';
    b.setAttribute('aria-pressed', picked.has(t));
    b.addEventListener('click', () => { picked.has(t) ? picked.delete(t) : picked.add(t); drawTags(); });
    $('tags').appendChild(b);
  });
}
$('saveBtn').addEventListener('click', () => {
  if (!(start && dest) || !(pts.length || snapped)) { toast('Build a route first: destination plus waypoints or a drawing.'); return; }
  picked = new Set(); drawTags(); $('saveErr').textContent = ''; $('vSave').reset(); show('vSave'); $('fName').focus();
});
$('fName').addEventListener('input', () => $('saveErr').textContent = '');
$('vSave').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('fName').value.trim();
  if (!name) { $('saveErr').textContent = 'Give your route a name.'; $('fName').focus(); return; }
  routes.unshift({
    id: Date.now().toString(36), name, note: $('fNote').value.trim(), tags: [...picked],
    start: arr(start), dest: arr(dest), pts: pts.map(arr), drawn, snap: snapBox.checked, created: Date.now()
  });
  LS.set('er_routes', routes);
  toast('Route saved'); say('route_saved', 'Route saved'); show('vBuild');
});
function loadRoute(r) {
  start = ll(r.start); dest = ll(r.dest); pts = r.pts.map(ll); drawn = !!r.drawn; loadedSaved = true;
  snapBox.checked = !!r.snap; usual = null;
  changed(true);
  map.fitBounds(L.latLngBounds(full()).pad(0.2), { maxZoom: 17 });
  setMode('tap');
}
function listRoutes() {
  const box = $('routeList'); box.innerHTML = '';
  if (!routes.length) { box.innerHTML = '<div class="empty">No saved routes yet. Build one and tap Save.</div>'; return; }
  routes.forEach(r => {
    const c = document.createElement('div'); c.className = 'card';
    const h = document.createElement('h3'); h.textContent = r.name; c.appendChild(h);
    const meta = [fmtDist(length([r.start, ...r.pts, r.dest].map(ll))), r.drawn ? 'Drawn' : `${r.pts.length} waypoints`, ...(r.tags || [])].join(' · ');
    const p1 = document.createElement('p'); p1.textContent = meta; c.appendChild(p1);
    if (r.note) { const p2 = document.createElement('p'); p2.textContent = r.note; c.appendChild(p2); }
    const row = document.createElement('div'); row.className = 'row';
    [['Load', () => { loadRoute(r); show('vBuild'); }], ['Share', () => shareRoute(r)], ['Delete', () => {
      routes = routes.filter(x => x.id !== r.id); LS.set('er_routes', routes); listRoutes(); toast('Route deleted');
    }]].forEach(([t, fn]) => { const b = document.createElement('button'); b.textContent = t; b.addEventListener('click', fn); row.appendChild(b); });
    c.appendChild(row); box.appendChild(c);
  });
}
$('routesBtn').addEventListener('click', () => { listRoutes(); show('vRoutes'); });

/* ---------- share links ---------- */
function encPoly(points) {
  let out = '', pl = 0, pg = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  points.forEach(([la, lo]) => { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; });
  return out;
}
function decPoly(str) {
  const out = []; let i = 0, la = 0, lo = 0;
  const next = () => { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return (r & 1) ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { la += next(); lo += next(); out.push([la / 1e5, lo / 1e5]); }
  return out;
}
const b64e = s => { const b = new TextEncoder().encode(s); let bin = ''; b.forEach(x => bin += String.fromCharCode(x)); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64d = s => { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); };
async function shareRoute(r) {
  const payload = b64e(JSON.stringify({ n: r.name, o: r.note, t: r.tags, p: encPoly([r.start, ...r.pts, r.dest]), d: r.drawn ? 1 : 0, s: r.snap ? 1 : 0 }));
  const url = location.origin + location.pathname + '#r=' + payload;
  try {
    if (navigator.share) { await navigator.share({ title: 'Escape Routes: ' + r.name, text: 'Try my route on Escape Routes', url }); return; }
    await navigator.clipboard.writeText(url); toast('Share link copied');
  } catch (e) { if (e && e.name !== 'AbortError') toast('Couldn\'t share. Try again.'); }
}
let shared = null;
function readShared() {
  const m = location.hash.match(/^#r=([\w-]+)/);
  if (!m) return;
  try {
    const o = JSON.parse(b64d(m[1])); const all = decPoly(o.p);
    if (all.length < 2) throw 0;
    shared = { id: Date.now().toString(36), name: String(o.n || 'Shared route').slice(0, 40), note: String(o.o || '').slice(0, 160), tags: Array.isArray(o.t) ? o.t.filter(t => TAGS.includes(t)) : [],
      start: all[0], dest: all[all.length - 1], pts: all.slice(1, -1), drawn: !!o.d, snap: !!o.s, created: Date.now() };
    loadRoute(shared);
    $('shName').textContent = shared.name;
    $('shNote').textContent = shared.note || 'Someone shared this route with you.';
    show('vShared');
  } catch (e) { toast('That share link looks broken'); }
}
function clearHash() { history.replaceState(null, '', location.pathname + location.search); }
$('shSave').addEventListener('click', () => {
  if (shared) { routes.unshift(shared); LS.set('er_routes', routes); toast('Saved to your routes'); }
  shared = null; clearHash(); show('vBuild');
});

/* ---------- feedback ---------- */
$('feedbackBtn').addEventListener('click', () => { $('fbErr').textContent = ''; show('vFeedback'); });
$('fbText').addEventListener('input', () => $('fbErr').textContent = '');
$('fbCopy').addEventListener('click', async () => {
  const t = $('fbText').value.trim();
  if (!t) { $('fbErr').textContent = 'Write something first.'; return; }
  try { await navigator.clipboard.writeText(`${t}\n\n[Escape Routes test 0.1 · ${navigator.userAgent}]`); toast('Copied. Send it to Rassir on Discord.'); }
  catch (e) { $('fbErr').textContent = 'Couldn\'t copy. Select the text and copy it yourself.'; }
});

document.querySelectorAll('.back').forEach(b => b.addEventListener('click', () => {
  if (!$('vShared').hidden) { shared = null; clearHash(); }
  show('vBuild');
}));

/* ---------- sheet + status ---------- */
const sheet = $('sheet');
$('grab').addEventListener('click', () => sheet.classList.toggle('min'));
new ResizeObserver(() => document.documentElement.style.setProperty('--sheetH', sheet.offsetHeight + 'px')).observe(sheet);
function net() { const on = navigator.onLine; $('net').textContent = on ? 'Online' : 'Offline'; $('net').classList.toggle('off', !on); stats(); }
addEventListener('online', net); addEventListener('offline', net);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

setMode('dest'); net(); render(); readShared(); startGPS();
})();
