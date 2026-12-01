/* Baltimore Air — Sahil Lab
 * Live monitors (EPA AirNow, archived hourly by a GitHub Action into data/stations_7d.json)
 * + CAMS model history/forecast and weather (Open-Meteo, called from the browser).
 */
(() => {
'use strict';
const TZ = 'America/New_York';
const HOME = { lat: 39.2904, lon: -76.6122, name: 'Baltimore City' };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const S = {
  loc: store.get('ba-loc', HOME), air: null, wx: null, mon: null,
  nowSrc: 'mon', metric: 'aqi', surface: false, hc: store.get('ba-hc', false), labels: true,
  tIdx: 0, latestIdx: -1, pol: 'us_aqi', range: 12, obs: true, charts: {}, playing: null, selStn: null
};

/* ---------------- AQI ---------------- */
const CATS = [
  { max: 50, name: 'Good', c: '#4fae6b', hc: '#009E73', g: 'Air quality is satisfactory and poses little or no risk.', s: 'A great time to be active outside.' },
  { max: 100, name: 'Moderate', c: '#e2c046', hc: '#F0E442', g: 'Acceptable for most people.', s: 'Unusually sensitive people should consider reducing prolonged or heavy outdoor exertion.' },
  { max: 150, name: 'Unhealthy for Sensitive Groups', c: '#e5883c', hc: '#E69F00', g: 'The general public is less likely to be affected.', s: 'People with heart or lung disease, older adults, children and teens should reduce prolonged or heavy outdoor exertion.' },
  { max: 200, name: 'Unhealthy', c: '#d24b4b', hc: '#D55E00', g: 'Everyone may begin to feel effects. Reduce prolonged or heavy outdoor exertion.', s: 'Sensitive groups should avoid prolonged or heavy outdoor exertion.' },
  { max: 300, name: 'Very Unhealthy', c: '#8c5ba6', hc: '#CC79A7', g: 'Health alert: everyone should avoid prolonged or heavy outdoor exertion.', s: 'Sensitive groups should avoid all outdoor physical activity.' },
  { max: 1e9, name: 'Hazardous', c: '#7a2a3e', hc: '#7A0177', g: 'Emergency conditions: everyone should avoid all outdoor exertion.', s: 'Stay indoors and keep activity levels low.' }
];
const catIdx = a => CATS.findIndex(c => a <= c.max);
const cat = a => CATS[Math.max(0, catIdx(a))];
const col = a => a == null || isNaN(a) ? '#6b7280' : (S.hc ? cat(a).hc : cat(a).c);
function ink(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140 ? '#111' : '#fff';
}
const BP = {
  pm25: [[0, 9, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]],
  pm10: [[0, 54, 0, 50], [55, 154, 51, 100], [155, 254, 101, 150], [255, 354, 151, 200], [355, 424, 201, 300], [425, 604, 301, 500]],
  o3: [[0, 54, 0, 50], [55, 70, 51, 100], [71, 85, 101, 150], [86, 105, 151, 200], [106, 200, 201, 300]],
  no2: [[0, 53, 0, 50], [54, 100, 51, 100], [101, 360, 101, 150], [361, 649, 151, 200], [650, 1249, 201, 300], [1250, 2049, 301, 500]],
  so2: [[0, 35, 0, 50], [36, 75, 51, 100], [76, 185, 101, 150], [186, 304, 151, 200], [305, 604, 201, 300], [605, 1004, 301, 500]],
  co: [[0, 4.4, 0, 50], [4.5, 9.4, 51, 100], [9.5, 12.4, 101, 150], [12.5, 15.4, 151, 200], [15.5, 30.4, 201, 300], [30.5, 50.4, 301, 500]]
};
function aqiOf(p, c) {
  if (c == null || isNaN(c) || !BP[p]) return null;
  c = Math.max(0, c);
  for (const [cl, ch, il, ih] of BP[p]) if (c <= ch) return Math.round((ih - il) / (ch - cl) * (Math.max(c, cl) - cl) + il);
  return 500;
}
const POL = [
  { k: 'us_aqi', lab: 'AQI', unit: '', mon: 'aqi' },
  { k: 'pm2_5', lab: 'PM2.5', unit: 'µg/m³', mon: 'pm25', aqiK: 'us_aqi_pm2_5', ap: 'pm25', name: 'Fine particles' },
  { k: 'pm10', lab: 'PM10', unit: 'µg/m³', mon: 'pm10', aqiK: 'us_aqi_pm10', ap: 'pm10', name: 'Coarse particles' },
  { k: 'ozone', lab: 'O₃', unit: 'ppb', f: 1 / 1.96, mon: 'o3', aqiK: 'us_aqi_ozone', ap: 'o3', name: 'Ozone' },
  { k: 'nitrogen_dioxide', lab: 'NO₂', unit: 'ppb', f: 1 / 1.88, mon: 'no2', aqiK: 'us_aqi_nitrogen_dioxide', ap: 'no2', name: 'Nitrogen dioxide' },
  { k: 'carbon_monoxide', lab: 'CO', unit: 'ppm', f: 1 / 1145, mon: 'co', aqiK: 'us_aqi_carbon_monoxide', ap: 'co', dp: 2, name: 'Carbon monoxide' },
  { k: 'sulphur_dioxide', lab: 'SO₂', unit: 'ppb', f: 1 / 2.62, mon: 'so2', aqiK: 'us_aqi_sulphur_dioxide', ap: 'so2', name: 'Sulfur dioxide' },
  { k: 'dust', lab: 'Dust', unit: 'µg/m³' },
  { k: 'uv_index', lab: 'UV', unit: '' }
];
const polBy = k => POL.find(p => p.k === k);
const conv = (P, v) => v == null ? null : (P.f ? +(v * P.f).toFixed(P.dp ?? 1) : +(+v).toFixed(1));

/* ---------------- time ---------------- */
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short' });
const lpCache = new Map();
function lp(ms) {
  let o = lpCache.get(ms); if (o) return o;
  const p = {}; for (const x of fParts.formatToParts(ms)) p[x.type] = x.value;
  o = { h: (+p.hour) % 24, wd: WD.indexOf(p.weekday), day: `${p.year}-${p.month}-${p.day}`, wdn: p.weekday };
  lpCache.set(ms, o); return o;
}
const fmtHM = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric' });
const fmtFull = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
const fmtTick = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const hlab = h => h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p';
function ago(ms) { const m = Math.round((Date.now() - ms) / 60000); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; }

/* ---------------- geo ---------------- */
function km(a, b, c, d) {
  const R = 6371, r = Math.PI / 180, dp = (c - a) * r, dl = (d - b) * r;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const SECT = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const sector = d => Math.round(((d % 360) + 360) % 360 / 22.5) % 16;

/* ---------------- ui helpers ---------------- */
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast._t); toast._t = setTimeout(() => t.style.display = 'none', ms); }
function seg(container, cb) {
  container.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    [...container.querySelectorAll('button')].forEach(x => x.classList.toggle('on', x === b));
    cb(b.dataset.v);
  });
}
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function theme() { return { text: cssv('--muted'), fg: cssv('--text'), grid: cssv('--grid'), acc: cssv('--accent'), acc2: cssv('--accent2'), bg: cssv('--bg2') }; }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const alpha = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const mean = a => { let s = 0, n = 0; for (const v of a) if (v != null && !isNaN(v)) { s += v; n++; } return n ? s / n : null; };

function mkChart(id, cfg) {
  if (S.charts[id]) S.charts[id].destroy();
  const el = document.getElementById(id); if (!el) return;
  S.charts[id] = new Chart(el, cfg);
  return S.charts[id];
}
function baseOpts(extra = {}) {
  const T = theme();
  return Object.assign({
    responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: T.text, boxWidth: 12, boxHeight: 12, usePointStyle: true } },
      tooltip: { backgroundColor: T.bg, titleColor: T.fg, bodyColor: T.fg, borderColor: T.grid, borderWidth: 1, padding: 10 }
    }
  }, extra);
}
function axis(extra = {}) { const T = theme(); return Object.assign({ ticks: { color: T.text, maxRotation: 0 }, grid: { color: T.grid }, border: { color: T.grid } }, extra); }

/* ---------------- data loading ---------------- */
const AIRV = 'pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,dust,uv_index,us_aqi,us_aqi_pm2_5,us_aqi_pm10,us_aqi_ozone,us_aqi_nitrogen_dioxide,us_aqi_sulphur_dioxide,us_aqi_carbon_monoxide';
const WXV = 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation_probability,boundary_layer_height';
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(r.status + ' ' + u); return r.json(); }

// fetch with a time limit, so a busy server never holds the page up
async function getJSONt(u, ms = 9000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status + ' ' + u); const d = await r.json(); if (d && d.error) throw new Error(d.reason || 'error'); return d; }
  finally { clearTimeout(t); }
}
async function loadModel() {
  const { lat, lon } = S.loc, tz = encodeURIComponent(TZ);
  const wq = `latitude=${lat}&longitude=${lon}&hourly=${WXV}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m&past_days=92&forecast_days=5&timeformat=unixtime&timezone=${tz}&wind_speed_unit=mph&temperature_unit=fahrenheit`;
  let air, wx, snap = null;
  try {
    [air, wx] = await Promise.all([
      getJSONt(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&hourly=${AIRV}&current=${AIRV}&past_days=92&forecast_days=5&timeformat=unixtime&timezone=${tz}`),
      getJSONt(`https://api.open-meteo.com/v1/forecast?${wq}`, 7000).catch(() => getJSONt(`https://historical-forecast-api.open-meteo.com/v1/forecast?${wq}`))
    ]);
  } catch (e) {
    // Open-Meteo busy: use the hourly snapshot this site keeps of the same model (central Baltimore)
    snap = await getJSON('data/model_home.json?v=' + Math.floor(Date.now() / 600000));
    air = snap.air; wx = snap.wx;
  }
  air.t = air.hourly.time.map(x => x * 1000);
  wx.t = wx.hourly.time.map(x => x * 1000);
  wx.idx = new Map(wx.t.map((t, i) => [t, i]));
  const now = Date.now();
  air.nowI = Math.max(0, air.t.findLastIndex(t => t <= now));
  S.air = air; S.wx = wx; S.modelSnap = !!snap;
  const d = $('#freshMod');
  d.innerHTML = snap
    ? `<span class="dot" style="background:#e2c046"></span>Model: hourly copy · ${ago(snap.fetched * 1000)}`
    : `<span class="dot" style="background:#22c55e"></span>Model: ${fmtFull.format(air.current.time * 1000)}`;
}

async function loadMon() {
  try {
    const m = await getJSON('data/stations_7d.json?v=' + Math.floor(Date.now() / 300000));
    m.t = m.hours.map(h => Date.parse(h.replace('Z', ':00Z')));
    m.stations = m.stations.filter(s => s.series && Object.keys(s.series).length);
    let li = -1;
    for (const s of m.stations) for (const k of ['pm25_aqi', 'o3_aqi', 'no2_aqi', 'pm25', 'o3', 'no2']) {
      const a = s.series[k]; if (!a) continue;
      for (let i = a.length - 1; i > li; i--) if (a[i] != null) { li = i; break; }
    }
    m.latestIdx = li;
    S.mon = li >= 0 ? m : null;
    if (S.mon) {
      if (S.tIdx === S.latestIdx || S.latestIdx < 0) S.tIdx = li;
      S.latestIdx = li;
      $('#freshMon').innerHTML = `<span class="dot live"></span>Monitors: ${fmtFull.format(m.t[li] + 3600e3)} · ${ago(m.t[li] + 3600e3)}`;
    }
  } catch (e) { S.mon = null; }
  if (!S.mon) {
    S.nowSrc = 'mod';
    $$('#nowSrc button').forEach(b => b.classList.toggle('on', b.dataset.v === 'mod'));
    $('#freshMon').innerHTML = `<span class="dot" style="background:#f59e0b"></span>Monitor archive is building (first run)`;
  }
}

/* monitors helpers */
const sv = (st, k, i) => (st.series[k] ? st.series[k][i] : null);
function subAQI(st, p, i) { let a = sv(st, p + '_aqi', i); if (a == null) a = aqiOf(p, sv(st, p, i)); return a; }
function stnAQI(st, i, metric = 'aqi') {
  if (metric !== 'aqi') return subAQI(st, metric, i);
  let m = null; for (const p of ['pm25', 'o3', 'no2', 'pm10']) { const a = subAQI(st, p, i); if (a != null) m = Math.max(m ?? 0, a); } return m;
}
function latestOf(st, key, from, back = 3) { for (let i = from; i >= Math.max(0, from - back); i--) { const v = key === 'aqi' ? stnAQI(st, i) : sv(st, key, i); if (v != null) return { v, i }; } return null; }
function byDistance() { return S.mon ? S.mon.stations.map(s => ({ s, d: km(S.loc.lat, S.loc.lon, s.lat, s.lon) })).sort((a, b) => a.d - b.d) : []; }
function nearestWith(key) {
  for (const { s, d } of byDistance()) { const r = latestOf(s, key, S.mon.latestIdx); if (r) return { s, d, ...r }; }
  return null;
}

/* ---------------- motion helpers ---------------- */
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(el, to, dur = 1100, dp = 0) {
  if (!el || to == null || isNaN(to)) return;
  if (RM) { el.textContent = (+to).toFixed(dp); return; }
  const t0 = performance.now(), from = 0;
  const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = (from + (to - from) * e).toFixed(dp); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

/* ---------------- HERO (instrument readouts) ---------------- */
let heroState = { a: null };
function updateHero(a, dom, src) {
  heroState = { a, dom };
  const c = a == null ? null : cat(a), C = col(a);
  document.documentElement.style.setProperty('--cw', C);
  const nMon = S.mon ? S.mon.stations.length : 0;
  const when = S.mon && src === 'mon' ? fmtFull.format(S.mon.t[S.mon.latestIdx] + 3600e3) : S.air ? fmtFull.format(S.air.current.time * 1000) : '';
  const where = S.loc.name === HOME.name ? 'Baltimore City' : esc(S.loc.name);
  $('#heroSub').innerHTML = a == null ? 'No current reading.' : `${where}: <b>AQI ${a} · ${c.name}</b>${dom ? `, driven by <b>${dom.lab}</b>` : ''}. ${src === 'mon' ? `Measured by ${nMon} EPA and state regulatory monitors` : 'Estimated by the CAMS model'}, ${when} ET. ${c.g}`;
  countUp($('#hcVal'), a ?? 0);
  $('#hcCat').innerHTML = c ? `<span class="dot" style="background:${C}"></span>${c.name}` : '—';
  $('#hcSrc').textContent = src === 'mon' ? 'EPA' : 'MODEL';
  // pollutant readouts: nearest monitor if available, else model
  const ro = (id, P, monKey) => {
    let v = null, note = P.unit;
    if (S.mon && src === 'mon') { const r = nearestWith(monKey); if (r) { v = r.v; note = `${P.unit} · ${r.s.name}`; } }
    if (v == null && S.air) { v = conv(P, S.air.current[P.k]); note = `${P.unit} · model`; }
    const el = $('#' + id); if (v != null) countUp(el, v, 900, (String(v).split('.')[1] || '').length); else el.textContent = '–';
    $('#' + id + 'S').textContent = note;
  };
  ro('roPm', polBy('pm2_5'), 'pm25'); ro('roO3', polBy('ozone'), 'o3'); ro('roNo2', polBy('nitrogen_dioxide'), 'no2');
  if (S.wx) {
    const w = S.wx.current, wi = S.wx.idx.get(S.air.t[S.air.nowI]), blh = wi != null ? S.wx.hourly.boundary_layer_height[wi] : null;
    $('#roWind').innerHTML = `${Math.round(w.wind_speed_10m)}`; $('#roWindS').textContent = `mph · from ${SECT[sector(w.wind_direction_10m)]} (${Math.round(w.wind_direction_10m)}°)`;
    $('#roBlh').textContent = blh == null ? '–' : Math.round(blh); $('#roBlhS').textContent = `m · ${blh == null ? '' : blh < 300 ? 'shallow, poor dispersion' : blh < 800 ? 'moderate dispersion' : 'good dispersion'}`;
  }
  if (S.air) {
    const A = S.air, i0 = A.nowI, seg = A.hourly.us_aqi.slice(i0, i0 + 24), mx = Math.max(60, ...seg.filter(v => v != null));
    $('#hcBars').innerHTML = seg.map((v, k) => `<i title="${fmtHM.format(A.t[i0 + k])}: AQI ${v ?? '–'}" style="height:${v == null ? 2 : Math.max(6, 100 * v / mx)}%;background:${col(v)};animation-delay:${k * 18}ms"></i>`).join('');
    $('#hcHours').innerHTML = [0, 6, 12, 18, 23].map(k => `<span>${A.t[i0 + k] ? hlab(lp(A.t[i0 + k]).h) : ''}</span>`).join('');
    const pk = Math.max(...seg.filter(v => v != null)), pi = seg.indexOf(pk);
    $('#hcPeak').innerHTML = `peak ${pk} · ${fmtHM.format(A.t[i0 + pi])}`;
  }
}
function renderTicker() {
  if (!S.mon) return;
  const li = S.mon.latestIdx;
  const items = S.mon.stations.map(s => ({ s, r: latestOf(s, 'aqi', li) })).filter(o => o.r).map(({ s, r }) =>
    `<span class="ticker-item"><span class="sq" style="background:${col(r.v)}"></span><b>${esc(s.name)}</b>${esc(s.state || '')}<span>AQI ${r.v}</span></span>`).join('');
  $('#ticker').innerHTML = items + items;
}

/* ---------------- shared MapLibre helpers ---------------- */
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';   // bright vector basemap (OpenFreeMap / OpenMapTiles / OSM)
const GL_OK = (() => { try { const c = document.createElement('canvas'); return !!(window.maplibregl && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; } })();
const MAP_ATTR = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const firstSymbol = m => (m.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
const FONT_B = ['Noto Sans Bold'], FONT_R = ['Noto Sans Regular'];
function glMap(id, opts = {}) {
  if (!GL_OK) { $('#' + id).innerHTML = '<div class="notice" style="margin:16px">Interactive maps need WebGL, which this browser has turned off.</div>'; return null; }
  const m = new maplibregl.Map({ container: id, style: STYLE, center: [-76.62, 39.29], zoom: 9.4, minZoom: 5, maxZoom: 17, attributionControl: false, cooperativeGestures: true, dragRotate: true, ...(({ credit, ...o }) => o)(opts) });
  m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: opts.credit || '' }), 'bottom-right');
  m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  m.addControl(new maplibregl.FullscreenControl(), 'top-right');
  m.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left');
  return m;
}
// administrative boundaries (U.S. Census TIGERweb via scripts/fetch_boundaries.py) drawn under the labels
function addBoundaries(m) {
  const before = firstSymbol(m);
  m.addSource('bnd', { type: 'geojson', data: 'data/boundaries.geojson' });
  m.addLayer({ id: 'bnd-city-fill', type: 'fill', source: 'bnd', filter: ['==', ['get', 'geoid'], '24510'], paint: { 'fill-color': '#0b5cd5', 'fill-opacity': .05 } }, before);
  m.addLayer({ id: 'bnd-county', type: 'line', source: 'bnd', filter: ['all', ['==', ['get', 'kind'], 'county'], ['!=', ['get', 'geoid'], '24510']], paint: { 'line-color': '#59636e', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, .6, 12, 1.4], 'line-dasharray': [3, 2], 'line-opacity': .7 } }, before);
  m.addLayer({ id: 'bnd-state', type: 'line', source: 'bnd', filter: ['==', ['get', 'kind'], 'state'], paint: { 'line-color': '#3d4550', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 12, 2.6], 'line-opacity': .75 } }, before);
  m.addLayer({ id: 'bnd-city-casing', type: 'line', source: 'bnd', filter: ['==', ['get', 'geoid'], '24510'], paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 3.5, 13, 7], 'line-opacity': .9 } });
  m.addLayer({ id: 'bnd-city', type: 'line', source: 'bnd', filter: ['==', ['get', 'geoid'], '24510'], paint: { 'line-color': '#0b5cd5', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.6, 13, 3.4] } });
  m.addLayer({ id: 'bnd-county-label', type: 'symbol', source: 'bnd', filter: ['==', ['get', 'kind'], 'county'], minzoom: 8.5, maxzoom: 12,
    layout: { 'symbol-placement': 'line', 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT_R, 'text-size': 10, 'text-letter-spacing': .12, 'symbol-spacing': 420, 'text-offset': [0, -.7] },
    paint: { 'text-color': '#4b5563', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
}
function boundaryImageryMode(m, on) {
  if (!m.getLayer('bnd-county')) return;
  m.setPaintProperty('bnd-county', 'line-color', on ? '#ffffff' : '#59636e');
  m.setPaintProperty('bnd-state', 'line-color', on ? '#ffffff' : '#3d4550');
  m.setPaintProperty('bnd-city', 'line-color', on ? '#ffd166' : '#0b5cd5');
  m.setPaintProperty('bnd-city-casing', 'line-color', on ? '#000000' : '#ffffff');
  m.setPaintProperty('bnd-city-fill', 'fill-opacity', on ? 0 : .05);
  m.setPaintProperty('bnd-county-label', 'text-color', on ? '#ffffff' : '#4b5563');
  m.setPaintProperty('bnd-county-label', 'text-halo-color', on ? '#000000' : '#ffffff');
}
function stationsGeoJSON(i, metric = 'aqi') {
  const f = [];
  if (S.mon) for (const st of S.mon.stations) {
    const has = metric === 'aqi' || st.series[metric] || st.series[metric + '_aqi']; if (!has) continue;
    const a = stnAQI(st, i, metric), c = col(a);
    f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [st.lon, st.lat] }, properties: { id: st.id, name: st.name, aqi: a ?? -1, label: a == null ? '' : String(a), c: a == null ? '#8a96a3' : c, ink: a == null ? '#ffffff' : ink(c) } });
  }
  return { type: 'FeatureCollection', features: f };
}

/* ---------------- Regional panel: bright map + NASA GIBS layers ---------------- */
const Sat = (() => {
  const B = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/';
  const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(d);
  const yesterday = ymd(new Date(Date.now() - 864e5));
  const LY = {
    map: { src: 'Street map: OpenFreeMap · boundaries: U.S. Census TIGER' },
    true: { id: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', lvl: 9, ext: 'jpg', date: yesterday, src: `VIIRS NOAA-20 true color · ${yesterday}` },
    aod: { id: 'MODIS_Combined_Value_Added_AOD', lvl: 6, ext: 'png', date: yesterday, src: `MODIS Terra+Aqua aerosol optical depth · ${yesterday}`, over: true, legendImg: 'https://gibs.earthdata.nasa.gov/legends/MODIS_Combined_Value_Added_AOD_H.svg' },
    no2: { id: 'TROPOMI_L2_Nitrogen_Dioxide_Tropospheric_Column', lvl: 6, ext: 'png', date: yesterday, src: `Sentinel-5P TROPOMI tropospheric NO₂ · ${yesterday}`, over: true, legend: ['lower', 'linear-gradient(90deg,#fff6c2,#f7cf6a,#e88a2e,#a8461a,#5a2108)', 'higher NO₂ column'] },
    night: { id: 'VIIRS_Black_Marble', lvl: 8, ext: 'png', date: '2016-01-01', src: 'VIIRS Black Marble night lights (2016 composite)' },
  };
  const tiles = l => [`${B}${l.id}/default/${l.date}/GoogleMapsCompatible_Level${l.lvl}/{z}/{y}/{x}.${l.ext}`];
  let m, cur = 'map', ready = false;
  function init() {
    m = glMap('satMap', { zoom: 8.7, center: [-76.62, 39.3], credit: 'Boundaries: U.S. Census' }); if (!m) return;
    m.on('load', () => {
      const before = firstSymbol(m);
      for (const k of ['true', 'night', 'aod', 'no2']) {
        m.addSource('g-' + k, { type: 'raster', tiles: tiles(LY[k]), tileSize: 256, maxzoom: LY[k].lvl, attribution: 'Imagery: NASA EOSDIS GIBS' + (k === 'no2' ? ' · Copernicus Sentinel-5P' : '') });
        m.addLayer({ id: 'g-' + k, type: 'raster', source: 'g-' + k, layout: { visibility: 'none' }, paint: { 'raster-opacity': LY[k].over ? .72 : 1, 'raster-fade-duration': 200 } }, before);
      }
      addBoundaries(m);
      m.addSource('stn', { type: 'geojson', data: stationsGeoJSON(S.latestIdx) });
      m.addLayer({ id: 'stn', type: 'circle', source: 'stn', filter: ['>=', ['get', 'aqi'], 0], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 4, 12, 9], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
      const pop = new maplibregl.Popup({ closeButton: false, offset: 10 });
      m.on('mouseenter', 'stn', e => { m.getCanvas().style.cursor = 'pointer'; const p = e.features[0].properties; pop.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(p.name)}</b><br><span class="mono">AQI ${p.label}</span>`).addTo(m); });
      m.on('mouseleave', 'stn', () => { m.getCanvas().style.cursor = ''; pop.remove(); });
      ready = true; set(cur);
    });
    m.on('mousemove', e => { $('#satCoord').textContent = `${e.lngLat.lat.toFixed(3)}°N ${Math.abs(e.lngLat.lng).toFixed(3)}°W`; });
    seg($('#satSeg'), set);
  }
  function set(k) {
    cur = k; if (!ready) return;
    const vis = { true: k === 'true' || k === 'aod' || k === 'no2', night: k === 'night', aod: k === 'aod', no2: k === 'no2' };
    for (const id in vis) m.setLayoutProperty('g-' + id, 'visibility', vis[id] ? 'visible' : 'none');
    boundaryImageryMode(m, k !== 'map');
    $('.sat').classList.toggle('bright', k === 'map');
    $('#satSrc').textContent = LY[k].src;
    $('#satLegend').innerHTML = LY[k].legendImg ? `<img src="${LY[k].legendImg}" alt="AOD colour scale" style="height:26px;max-width:260px;background:#fff;border-radius:2px">` : LY[k].legend ? `<span>${LY[k].legend[0]}</span><span class="g" style="background:${LY[k].legend[1]}"></span><span>${LY[k].legend[2]}</span>` : '';
  }
  return { init, mark() { if (ready && m.getSource('stn')) m.getSource('stn').setData(stationsGeoJSON(S.latestIdx)); } };
})();
function clock() {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const g = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const tick = () => { const d = new Date(); $('#clock').innerHTML = `<b>${f.format(d)}</b> ET<br>${g.format(d)} UTC`; };
  tick(); setInterval(tick, 1000);
}

/* ---------------- NOW ---------------- */
function dial(a, label) {
  const svg = $('#dialSvg'), cx = 115, cy = 118, R = 92, start = 135, span = 270, n = 6;
  const pos = v => { if (v == null) return 0; const edges = [0, 50, 100, 150, 200, 300, 500]; let k = 0; while (k < 5 && v > edges[k + 1]) k++; const f = Math.min(1, (v - edges[k]) / (edges[k + 1] - edges[k])); return (k + f) / n; };
  const pt = (frac, r = R) => { const ang = (start + span * frac) * Math.PI / 180; return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]; };
  const arc = (f0, f1, r = R) => { const [x0, y0] = pt(f0, r), [x1, y1] = pt(f1, r); const large = (f1 - f0) * span > 180 ? 1 : 0; return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1}`; };
  let s = '';
  CATS.forEach((c, k) => { s += `<path d="${arc(k / n + .006, (k + 1) / n - .006)}" stroke="${S.hc ? c.hc : c.c}" stroke-opacity=".35" stroke-width="6" fill="none" stroke-linecap="round"/>`; });
  const f = pos(a), C = col(a);
  if (a != null) {
    s += `<path class="arcv" pathLength="1" d="${arc(0.003, Math.max(0.01, f))}" stroke="${C}" stroke-width="6" fill="none" stroke-linecap="butt"/>`;
    const [mx, my] = pt(f); s += `<circle class="knob" cx="${mx}" cy="${my}" r="6" fill="var(--panel)" stroke="${C}" stroke-width="3"/>`;
  }
  s += `<text id="dialNum" x="${cx}" y="${cy + 8}" text-anchor="middle" style="font:500 54px 'IBM Plex Mono',monospace;fill:var(--text);letter-spacing:-2px">${a ?? '–'}</text>`;
  s += `<text x="${cx}" y="${cy + 36}" text-anchor="middle" style="font:500 11px 'IBM Plex Mono',monospace;fill:var(--muted);letter-spacing:.14em">US AQI</text>`;
  s += `<text x="${cx}" y="${cy + 100}" text-anchor="middle" style="font:600 14px 'Public Sans',sans-serif;fill:var(--text)">${a == null ? '' : esc(cat(a).name)}</text>`;
  svg.innerHTML = s;
  if (a != null) countUp(svg.querySelector('#dialNum'), a);
  const c = a == null ? null : cat(a);
  $('#advice').innerHTML = c ? `<div class="muted" style="font-size:12.5px;margin-bottom:10px">${label}</div><b>Everyone</b><p>${c.g}</p><b>Sensitive groups</b><p>${c.s}</p>` : `<p class="muted">${label}</p>`;
}

function skeleton() { $('#tiles').innerHTML = Array(6).fill('<div class="tile skel"></div>').join(''); $('#wx').innerHTML = Array(4).fill('<div class="tile skel" style="min-height:76px"></div>').join(''); }
function renderNow() {
  const tiles = [], keys = ['pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide', 'carbon_monoxide', 'sulphur_dioxide'];
  let overall = null, dom = null, label = '';
  if (S.nowSrc === 'mon' && S.mon) {
    for (const k of keys) {
      const P = polBy(k), r = nearestWith(P.mon);
      if (!r) { tiles.push({ P, v: null }); continue; }
      const a = subAQI(r.s, P.mon, r.i);
      tiles.push({ P, v: r.v, a, note: `${r.s.name} · ${r.d.toFixed(0)} km` });
      if (a != null && ['pm25', 'o3', 'no2', 'pm10'].includes(P.mon) && (overall == null || a > overall)) { overall = a; dom = P; }
    }
    label = `Measured by the nearest monitors, hour ending ${fmtFull.format(S.mon.t[S.mon.latestIdx] + 3600e3)}${dom ? ` · driven by <b style="display:inline;color:var(--text);text-transform:none;letter-spacing:0;font-size:inherit">${dom.lab}</b>` : ''}`;
    $('#srcNow').textContent = 'Source: EPA AirNow monitors.';
  } else if (S.air) {
    const c = S.air.current;
    for (const k of keys) { const P = polBy(k); tiles.push({ P, v: conv(P, c[k]), a: c[P.aqiK], note: 'CAMS model' }); }
    overall = c.us_aqi;
    let best = -1; for (const t of tiles) if (t.a != null && t.a > best) { best = t.a; dom = t.P; }
    label = `Model estimate for ${esc(S.loc.name)}, ${fmtFull.format(c.time * 1000)}${dom ? ` · driven by ${dom.lab}` : ''}`;
    $('#srcNow').textContent = 'Source: CAMS model via Open-Meteo.';
  }
  dial(overall, label);
  if (S.nowSrc === 'mon' || !S.mon) updateHero(overall, dom, S.nowSrc === 'mon' && S.mon ? 'mon' : 'mod');
  $('#tiles').innerHTML = tiles.map(({ P, v, a, note }) => `
    <div class="tile" title="${esc(note || '')}">
      <div class="lab"><span>${P.lab} <span class="hide-sm" style="color:var(--faint)">${P.name}</span></span><span class="mono" style="color:${col(a)}">${a ?? '–'}</span></div>
      <div class="num"><span class="cu" data-to="${v ?? ''}" data-dp="${v == null ? 0 : (String(v).split('.')[1] || '').length}">${v ?? '–'}</span><small>${v == null ? 'no data' : P.unit}</small></div>
      <div class="bar"><i style="width:${a == null ? 0 : Math.min(100, a / 2)}%;background:${col(a)}"></i></div>
      <div class="muted" style="font-size:11px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(note || '—')}</div>
    </div>`).join('');
  $$('#tiles .cu').forEach(e => { if (e.dataset.to !== '') countUp(e, +e.dataset.to, 900, +e.dataset.dp); });
  if (S.wx) {
    const w = S.wx.current, wi = S.wx.idx.get(S.air.t[S.air.nowI]), blh = wi != null ? S.wx.hourly.boundary_layer_height[wi] : null;
    const uv = S.air.current.uv_index == null ? null : (+S.air.current.uv_index).toFixed(1);
    $('#wx').innerHTML = `
      <div class="tile"><div class="lab">Temperature</div><div class="num">${Math.round(w.temperature_2m)}<small>°F</small></div></div>
      <div class="tile"><div class="lab">Humidity</div><div class="num">${Math.round(w.relative_humidity_2m)}<small>%</small></div></div>
      <div class="tile"><div class="lab">Wind <span>from ${SECT[sector(w.wind_direction_10m)]}</span></div><div class="num"><span style="display:inline-block;transform:rotate(${w.wind_direction_10m + 180}deg)">↑</span> ${Math.round(w.wind_speed_10m)}<small>mph</small></div></div>
      <div class="tile" title="Boundary-layer height: how deep the air that pollution mixes into is"><div class="lab">Mixing height <span>UV ${uv ?? '–'}</span></div><div class="num">${blh == null ? '–' : Math.round(blh)}<small>m</small></div></div>`;
  }
  if (S.wx) Wind.set(S.wx.current.wind_direction_10m, S.wx.current.wind_speed_10m);
  renderMonList();
}

function renderMonList() {
  if (!S.mon) { $('#monList').innerHTML = '<div class="notice">The hourly monitor archive is being built by the GitHub Action. It will appear within the hour.</div>'; return; }
  const li = S.mon.latestIdx;
  $('#monList').innerHTML = byDistance().slice(0, 7).map(({ s, d }) => {
    const r = latestOf(s, 'aqi', li), a = r ? r.v : null;
    const have = ['pm25', 'o3', 'no2', 'pm10', 'co', 'so2'].filter(k => s.series[k]).map(k => ({ pm25: 'PM2.5', o3: 'O₃', no2: 'NO₂', pm10: 'PM10', co: 'CO', so2: 'SO₂' }[k])).join(' · ');
    return `<div class="mon" data-id="${esc(s.id)}"><span class="chip" style="background:${col(a)};color:${ink(col(a))}">${a ?? '–'}</span>
      <span class="nm"><b>${esc(s.name)}</b> <span class="muted">· ${have}</span></span><span class="muted mono" style="font-size:12px">${d.toFixed(0)} km</span></div>`;
  }).join('');
}
$('#monList').addEventListener('click', e => {
  const m = e.target.closest('.mon'); if (!m) return;
  const st = S.mon.stations.find(s => s.id === m.dataset.id); if (!st) return;
  document.getElementById('map-sec').scrollIntoView({ behavior: 'smooth' });
  setTimeout(() => { if (map) map.flyTo({ center: [st.lon, st.lat], zoom: 11.5, speed: .9 }); selectStation(st); }, 450);
});

/* ---------------- MONITOR MAP (MapLibre GL) ---------------- */
let map, youMk, mapReady = false, mapPop;
const MB = [[38.30, -77.90], [40.25, -75.30]];
const IDW_COORDS = [[MB[0][1], MB[1][0]], [MB[1][1], MB[1][0]], [MB[1][1], MB[0][0]], [MB[0][1], MB[0][0]]];
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
function initMap() {
  $('#legend').innerHTML = CATS.map(c => `<i style="background:${S.hc ? c.hc : c.c}"></i>`).join('');
  map = glMap('map', { zoom: 9.6, center: [-76.62, 39.3], credit: 'Monitors: U.S. EPA AirNow · Boundaries: U.S. Census' }); if (!map) return;
  map.on('load', () => {
    const before = firstSymbol(map);
    map.addSource('idw', { type: 'image', url: BLANK, coordinates: IDW_COORDS });
    map.addLayer({ id: 'idw', type: 'raster', source: 'idw', layout: { visibility: 'none' }, paint: { 'raster-opacity': .5, 'raster-fade-duration': 0 } }, before);
    addBoundaries(map);
    map.addSource('stations', { type: 'geojson', data: stationsGeoJSON(S.tIdx, S.metric) });
    map.addLayer({ id: 'stn-halo', type: 'circle', source: 'stations', filter: ['>=', ['get', 'aqi'], 0], paint: { 'circle-radius': 22, 'circle-color': ['get', 'c'], 'circle-opacity': .18, 'circle-blur': .4 } });
    map.addLayer({ id: 'stn', type: 'circle', source: 'stations', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 9, 12, 15], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-opacity': ['case', ['<', ['get', 'aqi'], 0], .6, 1] } });
    map.addLayer({ id: 'stn-label', type: 'symbol', source: 'stations', layout: { 'text-field': ['get', 'label'], 'text-font': FONT_B, 'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 12, 13], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': ['get', 'ink'] } });
    map.addLayer({ id: 'stn-name', type: 'symbol', source: 'stations', minzoom: 10.5, layout: { 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': 11, 'text-offset': [0, 1.7], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#1f2933', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    mapPop = new maplibregl.Popup({ closeButton: false, offset: 14 });
    map.on('mouseenter', 'stn', e => { map.getCanvas().style.cursor = 'pointer'; const p = e.features[0].properties; mapPop.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(p.name)}</b><br><span class="mono">${S.metric === 'aqi' ? 'AQI' : S.metric.toUpperCase() + ' AQI'} ${p.label || '–'}</span>`).addTo(map); });
    map.on('mouseleave', 'stn', () => { map.getCanvas().style.cursor = ''; mapPop.remove(); });
    map.on('click', e => {
      const hit = map.queryRenderedFeatures(e.point, { layers: ['stn'] })[0];
      if (hit) { const st = S.mon && S.mon.stations.find(s => s.id === hit.properties.id); if (st) selectStation(st); return; }
      setLocation(+e.lngLat.lat.toFixed(4), +e.lngLat.lng.toFixed(4), `Point ${e.lngLat.lat.toFixed(3)}, ${Math.abs(e.lngLat.lng).toFixed(3)}°W`);
    });
    mapReady = true; renderMap(); pulse();
  });
  drawYou(); Wind.init();
}
function pulse() {   // gentle "live" breathing on the monitor halos
  if (RM || !mapReady) return;
  let t0 = performance.now();
  const step = now => { const k = ((now - t0) % 2600) / 2600; if (map.getLayer('stn-halo') && !document.hidden) { map.setPaintProperty('stn-halo', 'circle-radius', 14 + 16 * k); map.setPaintProperty('stn-halo', 'circle-opacity', .32 * (1 - k)); } requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const Wind = (() => {
  let cv, ctx, P = [], dir = 270, mph = 5, on = true, raf, vis = false, dpr = 1;
  function size() { const r = $('#map').getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); cv.width = r.width * dpr; cv.height = r.height * dpr; cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; }
  function init() {
    if (!$('#map')) return;
    cv = document.createElement('canvas'); cv.id = 'windCanvas'; $('#map').appendChild(cv); ctx = cv.getContext('2d');
    size(); addEventListener('resize', size);
    P = Array.from({ length: 220 }, () => ({ x: Math.random() * cv.width, y: Math.random() * cv.height, age: Math.random() * 120 }));
    new IntersectionObserver(e => { vis = e[0].isIntersecting; loop(); }).observe($('#map'));
    document.addEventListener('visibilitychange', loop);
  }
  function loop() {
    cancelAnimationFrame(raf); if (!ctx) return;
    if (!on || !vis || RM || document.hidden) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = 'rgba(0,0,0,.92)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'source-over';
    const to = (dir + 180) * Math.PI / 180, sp = (.6 + Math.min(25, mph) * .2) * dpr, dx = Math.sin(to) * sp, dy = -Math.cos(to) * sp;
    ctx.strokeStyle = 'rgba(30,64,120,.6)'; ctx.lineWidth = 1.2 * dpr; ctx.beginPath();
    for (const q of P) {
      const nx = q.x + dx + Math.sin((q.y + q.age) * .02) * .35 * dpr, ny = q.y + dy + Math.cos((q.x + q.age) * .02) * .35 * dpr;
      ctx.moveTo(q.x, q.y); ctx.lineTo(nx, ny); q.x = nx; q.y = ny; q.age++;
      if (q.age > 150 || q.x < 0 || q.y < 0 || q.x > cv.width || q.y > cv.height) { q.x = Math.random() * cv.width; q.y = Math.random() * cv.height; q.age = 0; }
    }
    ctx.stroke(); raf = requestAnimationFrame(loop);
  }
  return { init, set(d, s) { dir = d ?? 270; mph = s ?? 5; }, toggle(v) { on = v; loop(); } };
})();
function drawYou() {
  if (!map) return;
  if (!youMk) { const el = document.createElement('div'); el.className = 'you'; el.title = 'Your selected location'; youMk = new maplibregl.Marker({ element: el }).setLngLat([S.loc.lon, S.loc.lat]).addTo(map); }
  else youMk.setLngLat([S.loc.lon, S.loc.lat]);
}
function renderMap() {
  $('#legend').innerHTML = CATS.map(c => `<i style="background:${S.hc ? c.hc : c.c}"></i>`).join('');
  if (!S.mon) { $('#timeLab').textContent = '—'; return; }
  const i = S.tIdx;
  $('#timeLab').textContent = fmtFull.format(S.mon.t[i]);
  if (!mapReady) return;
  const gj = stationsGeoJSON(i, S.metric);
  map.getSource('stations').setData(gj);
  map.setLayoutProperty('stn-label', 'visibility', S.labels ? 'visible' : 'none');
  map.setLayoutProperty('stn-halo', 'visibility', S.playing ? 'none' : 'visible');
  const pts = gj.features.filter(f => f.properties.aqi >= 0).map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0], f.properties.aqi]);
  if (S.surface && pts.length >= 2) { map.getSource('idw').updateImage({ url: idw(pts), coordinates: IDW_COORDS }); map.setLayoutProperty('idw', 'visibility', 'visible'); }
  else map.setLayoutProperty('idw', 'visibility', 'none');
}
function idw(pts) {
  const W = 260, H = 240, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H);
  const [[la0, lo0], [la1, lo1]] = MB;
  for (let y = 0; y < H; y++) {
    const lat = la1 - (la1 - la0) * (y + .5) / H;
    for (let x = 0; x < W; x++) {
      const lon = lo0 + (lo1 - lo0) * (x + .5) / W;
      let sw = 0, sv2 = 0, dmin = 1e9;
      for (const [pa, po, v] of pts) { const dx = (po - lon) * 86, dy = (pa - lat) * 111, d2 = dx * dx + dy * dy + 1; const w = 1 / d2; sw += w; sv2 += w * v; dmin = Math.min(dmin, Math.sqrt(d2)); }
      const v = sv2 / sw, c = col(v), n = parseInt(c.slice(1), 16), a = Math.max(0, Math.min(1, 1 - (dmin - 20) / 45));
      const o = (y * W + x) * 4; img.data[o] = n >> 16; img.data[o + 1] = (n >> 8) & 255; img.data[o + 2] = n & 255; img.data[o + 3] = Math.round(a * 210);
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL();
}
function selectStation(st) {
  S.selStn = st;
  const i = S.tIdx;
  const rows = [['pm25', 'PM2.5', 'µg/m³'], ['o3', 'O₃', 'ppb'], ['no2', 'NO₂', 'ppb'], ['pm10', 'PM10', 'µg/m³'], ['co', 'CO', 'ppm'], ['so2', 'SO₂', 'ppb']]
    .filter(([k]) => st.series[k]).map(([k, l, u]) => { const v = sv(st, k, i), a = subAQI(st, k, i); return `<tr><td>${l}</td><td class="mono">${v ?? '–'} <span class="muted">${u}</span></td><td><span class="chip" style="background:${col(a)};color:${ink(col(a))}">${a ?? '–'}</span></td></tr>`; }).join('');
  if (map) { new maplibregl.Popup({ maxWidth: '290px', offset: 14 }).setLngLat([st.lon, st.lat]).setHTML(`<b>${esc(st.name)}</b><div class="muted" style="font-size:11.5px">${esc(st.agency)} · AQS ${esc(st.id)}</div><div class="muted" style="font-size:11.5px;margin-bottom:6px">${fmtFull.format(S.mon.t[i])}</div><table style="width:100%;font-size:12.5px">${rows}</table>`).addTo(map); }
  $('#stnPanel').innerHTML = `<label class="t">${esc(st.name)} · 7 days</label><div class="chart-box short" style="height:220px"><canvas id="stnChart"></canvas></div>`;
  const T = theme(), t = S.mon.t;
  const ds = [['pm25', 'PM2.5 µg/m³', T.acc], ['o3', 'O₃ ppb', '#d4a72c'], ['no2', 'NO₂ ppb', '#e5883c'], ['pm10', 'PM10 µg/m³', '#4fae6b']]
    .filter(([k]) => st.series[k]).map(([k, l, c]) => ({ label: l, data: st.series[k].map((v, j) => ({ x: t[j], y: v })), borderColor: c, backgroundColor: c, borderWidth: 1.5, pointRadius: 0, spanGaps: false, tension: .25 }));
  mkChart('stnChart', { type: 'line', data: { datasets: ds }, plugins: [cursorPlugin], options: baseOpts({ scales: { x: axis({ type: 'linear', min: t[0], max: t[t.length - 1], ticks: { color: T.text, maxTicksLimit: 4, callback: v => fmtTick.format(v) } }), y: axis({ beginAtZero: true }) }, plugins: { ...baseOpts().plugins, tooltip: { ...baseOpts().plugins.tooltip, callbacks: { title: it => fmtFull.format(it[0].parsed.x) } } } }) });
}
const cursorPlugin = { id: 'cursor', afterDatasetsDraw(c) { if (!S.mon) return; const x = c.scales.x.getPixelForValue(S.mon.t[S.tIdx]); const { top, bottom } = c.chartArea; const g = c.ctx; g.save(); g.strokeStyle = theme().fg; g.globalAlpha = .5; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore(); } };

function setTime(i) {
  S.tIdx = i; $('#timeSlider').value = i; renderMap();
  if (S.selStn && S.charts.stnChart) S.charts.stnChart.update('none');
}
function bindMap() {
  seg($('#metricSeg'), v => { S.metric = v; renderMap(); });
  $('#surfBtn').onclick = e => { S.surface = !S.surface; e.currentTarget.classList.toggle('on', S.surface); renderMap(); };
  $('#hcBtn').onclick = e => { S.hc = !S.hc; store.set('ba-hc', S.hc); e.currentTarget.classList.toggle('on', S.hc); rerenderAll(); };
  $('#hcBtn').classList.toggle('on', S.hc);
  $('#lblBtn').classList.add('on');
  $('#windBtn').onclick = e => { const v = !e.currentTarget.classList.contains('on'); e.currentTarget.classList.toggle('on', v); Wind.toggle(v); };
  $('#lblBtn').onclick = e => { S.labels = !S.labels; e.currentTarget.classList.toggle('on', S.labels); renderMap(); };
  $('#timeSlider').oninput = e => setTime(+e.target.value);
  $('#latestBtn').onclick = () => { stopPlay(); if (S.mon) setTime(S.latestIdx); };
  $('#playBtn').onclick = () => {
    if (S.playing) return stopPlay();
    if (!S.mon) return;
    let i = Math.max(0, S.latestIdx - 167); $('#playBtn').textContent = '❚❚ Pause';
    S.playing = setInterval(() => { setTime(i); i++; if (i > S.latestIdx) stopPlay(); }, 140);
  };
}
function stopPlay() { if (S.playing) clearInterval(S.playing); S.playing = null; $('#playBtn').textContent = '▶ Play 7 days'; }

/* ---------------- TIMELINE ---------------- */
function nowShadePlugin() {
  return { id: 'nowShade', beforeDatasetsDraw(c) {
    const { left, right, top, bottom } = c.chartArea, g = c.ctx, x = c.scales.x.getPixelForValue(Date.now());
    if (x > left && x < right) {
      g.save(); g.fillStyle = theme().grid; g.fillRect(x, top, right - x, bottom - top);
      g.strokeStyle = theme().acc; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke();
      g.setLineDash([]); g.fillStyle = theme().acc; g.font = '600 11px Inter'; g.fillText('NOW', x + 6, top + 14); g.fillStyle = theme().text; g.fillText('FORECAST →', x + 6, top + 28); g.restore();
    }
  } };
}
function bandPlugin(P) {
  return { id: 'bands', beforeDatasetsDraw(c) {
    const y = c.scales.y, { left, right } = c.chartArea, g = c.ctx; g.save();
    if (P.k === 'us_aqi') {
      let lo = 0; for (const k of CATS) { const hi = Math.min(k.max, 500); const y0 = y.getPixelForValue(Math.min(hi, y.max)), y1 = y.getPixelForValue(Math.max(lo, y.min)); if (lo < y.max) { g.fillStyle = alpha(S.hc ? k.hc : k.c, .05); g.fillRect(left, y0, right - left, y1 - y0); } lo = hi; }
    } else if (P.ap && BP[P.ap]) {
      g.setLineDash([3, 4]); g.font = '10px JetBrains Mono';
      BP[P.ap].slice(0, 3).forEach((b, k) => { const v = b[1]; if (v > y.max) return; const py = y.getPixelForValue(v); g.strokeStyle = alpha(S.hc ? CATS[k].hc : CATS[k].c, .7); g.beginPath(); g.moveTo(left, py); g.lineTo(right, py); g.stroke(); g.fillStyle = theme().text; g.fillText(`${CATS[k].name.split(' ')[0]} ≤ ${v}`, left + 6, py - 4); });
    }
    g.restore();
  } };
}
function monSeries(P) {
  if (!S.mon || !P.mon) return null;
  const want = P.mon;
  for (const { s, d } of byDistance()) {
    if (d > 40) break;
    if (want !== 'aqi' && !s.series[want]) continue;
    const data = S.mon.t.map((t, i) => ({ x: t + 1800e3, y: want === 'aqi' ? stnAQI(s, i) : sv(s, want, i) }));
    if (data.filter(p => p.y != null).length < 6) continue;
    return { s, d, data };
  }
  return null;
}
function renderTimeline() {
  if (!S.air) return;
  const P = polBy(S.pol), A = S.air, T = theme(), now = Date.now(), last = A.t[A.t.length - 1];
  const data = A.t.map((t, i) => ({ x: t, y: conv(P, A.hourly[P.k][i]) }));
  let xmin = A.t[0], xmax = last;
  if (S.range == 2) { xmin = now - 24 * 3.6e6; xmax = now + 24 * 3.6e6; } else if (S.range == 12) xmin = now - 7 * 864e5; else if (S.range == 30) xmin = now - 30 * 864e5;
  const colorBy = null;
  const ds = [{
    label: `Model ${P.lab}${P.unit ? ' (' + P.unit + ')' : ''}`, data, borderColor: T.acc, backgroundColor: alpha(T.acc.startsWith('#') ? T.acc : '#5ee7ff', .12),
    borderWidth: 1.6, pointRadius: 0, tension: .25, fill: P.k !== 'us_aqi', spanGaps: true,
    segment: colorBy ? { borderColor: c => colorBy((c.p0.parsed.y + c.p1.parsed.y) / 2) } : undefined
  }];
  const ms = S.obs ? monSeries(P) : null;
  if (ms) ds.push({ label: `Measured · ${ms.s.name}`, data: ms.data, borderColor: '#d4a72c', backgroundColor: '#d4a72c', borderWidth: 1.4, borderDash: [], pointRadius: 0, pointHoverRadius: 4, showLine: true, tension: .2, spanGaps: false });
  const ymax = Math.max(...data.filter(p => p.x >= xmin && p.x <= xmax && p.y != null).map(p => p.y), ...(ms ? ms.data.filter(p => p.y != null && p.x >= xmin).map(p => p.y) : [0]));
  mkChart('tlChart', {
    type: 'line', data: { datasets: ds }, plugins: [bandPlugin(P), nowShadePlugin()],
    options: baseOpts({
      scales: {
        x: axis({ type: 'linear', min: xmin, max: xmax, ticks: { color: T.text, maxTicksLimit: 9, callback: v => (xmax - xmin) < 4 * 864e5 ? fmtHM.format(v) : fmtTick.format(v) } }),
        y: axis({ beginAtZero: true, suggestedMax: P.k === 'us_aqi' ? Math.max(60, ymax * 1.15) : ymax * 1.15 })
      },
      plugins: { ...baseOpts().plugins, tooltip: { ...baseOpts().plugins.tooltip, callbacks: { title: it => fmtFull.format(it[0].parsed.x), label: it => ` ${it.dataset.label}: ${it.parsed.y}${P.k === 'us_aqi' && it.parsed.y != null ? ' · ' + cat(it.parsed.y).name : ''}` } } }
    })
  });
  // forecast summary: daily peak AQI for today + next 4 days
  const days = new Map();
  A.t.forEach((t, i) => { if (t < now - 3.6e6) return; const d = lp(t).day, a = A.hourly.us_aqi[i]; if (a == null) return; const o = days.get(d) || { a: -1, t, dom: '' }; if (a > o.a) { o.a = a; o.t = t; let b = -1; for (const p of POL) if (p.aqiK && A.hourly[p.aqiK][i] > b) { b = A.hourly[p.aqiK][i]; o.dom = p.lab; } } days.set(d, o); });
  $('#fcSummary').innerHTML = '<b style="color:var(--text)">Daily forecast peak:</b> ' + [...days.values()].slice(0, 5).map(o => `${fmtDay.format(o.t).split(',')[0]} <span class="chip" style="background:${col(o.a)};color:${ink(col(o.a))}">${o.a}</span> <span class="muted">${o.dom}</span>`).join(' &nbsp; ') +
    (ms ? ` &nbsp;·&nbsp; overlay: <b style="color:var(--text)">${esc(ms.s.name)}</b> (${ms.d.toFixed(0)} km)` : (S.obs && P.mon ? ' · no monitor nearby measures this pollutant' : ''));
}
function bindTimeline() {
  $('#polSeg').innerHTML = POL.map(p => `<button class="btn ${p.k === S.pol ? 'on' : ''}" data-v="${p.k}">${p.lab}</button>`).join('');
  seg($('#polSeg'), v => { S.pol = v; renderTimeline(); });
  seg($('#rangeSeg'), v => { S.range = +v; renderTimeline(); });
  $('#obsBtn').onclick = e => { S.obs = !S.obs; e.currentTarget.classList.toggle('on', S.obs); renderTimeline(); };
}

/* ---------------- PLAN ---------------- */
function renderPlan() {
  if (!S.air || !S.wx) return;
  const A = S.air, W = S.wx, i0 = A.nowI, hrs = [];
  for (let i = i0; i < Math.min(A.t.length, i0 + 48); i++) {
    const t = A.t[i], wi = W.idx.get(t), aqi = A.hourly.us_aqi[i], uv = A.hourly.uv_index[i] ?? 0;
    const pp = wi != null ? W.hourly.precipitation_probability[wi] ?? 0 : 0, tf = wi != null ? W.hourly.temperature_2m[wi] : null;
    const h = lp(t).h, day = h >= 6 && h < 22;
    let score = (aqi ?? 50) + (uv >= 6 ? (uv - 5) * 8 : 0) + (pp >= 50 ? 45 : pp * .3) + (tf == null ? 0 : tf < 32 ? (32 - tf) * 1.2 : tf > 88 ? (tf - 88) * 3 : 0);
    hrs.push({ t, aqi, uv, pp, tf, h, day, score });
  }
  const wins = [];
  for (let k = 0; k < hrs.length - 1; k++) if (hrs[k].day && hrs[k + 1].day && hrs[k].h + 1 === hrs[k + 1].h) wins.push({ k, s: (hrs[k].score + hrs[k + 1].score) / 2 });
  wins.sort((a, b) => a.s - b.s);
  const pick = [];
  for (const w of wins) { if (pick.every(p => Math.abs(p.k - w.k) >= 3)) pick.push(w); if (pick.length === 3) break; }
  const best = new Set(pick.flatMap(p => [p.k, p.k + 1]));
  $('#strip').innerHTML = hrs.map((o, k) => `<div class="${best.has(k) ? 'best' : ''}" title="${fmtHM.format(o.t)} · AQI ${o.aqi ?? '–'} · ${o.tf == null ? '' : Math.round(o.tf) + '°F · '}rain ${o.pp}% · UV ${(+o.uv).toFixed(1)}"
     style="background:${col(o.aqi)};opacity:${o.day ? 1 : .38}">${o.pp >= 50 ? '<span class="mk r"></span>' : ''}${o.uv >= 6 ? '<span class="mk u"></span>' : ''}</div>`).join('');
  $('#stripL').innerHTML = hrs.map(o => `<span>${o.h === 0 ? `<b style="color:var(--text)">${lp(o.t).wdn}</b>` : o.h % 6 === 0 ? hlab(o.h) : ''}</span>`).join('');
  $('#wins').innerHTML = pick.length ? pick.map((p, r) => {
    const a = hrs[p.k], b = hrs[p.k + 1], aq = Math.round(mean([a.aqi, b.aqi])), tf = mean([a.tf, b.tf]);
    return `<div class="win"><div class="rank">${r + 1}</div><div><div class="big">${lp(a.t).wdn} ${hlab(a.h)}–${hlab((b.h + 1) % 24)}</div>
      <div class="muted" style="font-size:12.5px">AQI <b style="color:${col(aq)}">${aq}</b> · ${tf == null ? '' : Math.round(tf) + '°F · '}rain ${Math.max(a.pp, b.pp)}% · UV ${Math.max(a.uv, b.uv).toFixed(0)}</div></div></div>`;
  }).join('') : '<div class="muted">No daytime hours in range.</div>';
}

/* ---------------- PATTERNS ---------------- */
const PLASMA = ['#440154', '#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725'];
function ramp(f) { f = Math.max(0, Math.min(1, f)); const x = f * (PLASMA.length - 1), i = Math.floor(x), r = x - i; if (i >= PLASMA.length - 1) return PLASMA.at(-1); const a = parseInt(PLASMA[i].slice(1), 16), b = parseInt(PLASMA[i + 1].slice(1), 16); const m = s => Math.round(((a >> s) & 255) * (1 - r) + ((b >> s) & 255) * r); return `rgb(${m(16)},${m(8)},${m(0)})`; }
function renderPatterns() {
  if (!S.air || !S.wx) return;
  const A = S.air, W = S.wx, now = Date.now(), T = theme();
  const past = []; A.t.forEach((t, i) => { if (t <= now) past.push(i); });
  // calendar
  const days = new Map();
  for (const i of past) { const d = lp(A.t[i]).day; if (!days.has(d)) days.set(d, { v: [], t: A.t[i] }); days.get(d).v.push(A.hourly.us_aqi[i]); }
  const arr = [...days.values()], off = lp(arr[0].t).wd;
  $('#cal').innerHTML = Array(off).fill('<div></div>').join('') + arr.map(o => { const m = mean(o.v); return `<div title="${fmtDay.format(o.t)}: mean AQI ${m == null ? '–' : Math.round(m)}" style="background:${m == null ? 'var(--grid)' : col(m)};opacity:${m == null ? 1 : .35 + .65 * Math.min(1, m / 100)}"></div>`; }).join('');
  // hour x weekday
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
  for (const i of past) { const v = A.hourly.pm2_5[i]; if (v == null) continue; const p = lp(A.t[i]); grid[p.wd][p.h].push(v); }
  const mg = grid.map(r => r.map(mean)), flat = mg.flat().filter(v => v != null), lo = Math.min(...flat), hi = Math.max(...flat);
  let h = '<div></div>' + Array.from({ length: 24 }, (_, k) => `<div style="text-align:center">${k % 3 === 0 ? hlab(k) : ''}</div>`).join('');
  mg.forEach((r, d) => { h += `<div class="rl">${WD[d]}</div>` + r.map((v, k) => `<div class="c" title="${WD[d]} ${hlab(k)}: ${v == null ? '–' : v.toFixed(1)} µg/m³" style="background:${v == null ? 'var(--grid)' : ramp((v - lo) / (hi - lo || 1))}"></div>`).join(''); });
  $('#hw').innerHTML = h;
  $('#hwScale').innerHTML = `<span>${lo.toFixed(1)}</span><div class="g" style="background:linear-gradient(90deg,${PLASMA.join(',')})"></div><span>${hi.toFixed(1)} µg/m³</span>`;
  // rose
  const sec = Array.from({ length: 16 }, () => []);
  for (const i of past) { const wi = W.idx.get(A.t[i]); if (wi == null) continue; const v = A.hourly.pm2_5[i], wd = W.hourly.wind_direction_10m[wi], ws = W.hourly.wind_speed_10m[wi]; if (v == null || wd == null || ws < 1) continue; sec[sector(wd)].push(v); }
  const sm = sec.map(a => mean(a) ?? 0), freq = sec.map(a => a.length), tot = freq.reduce((a, b) => a + b, 0);
  mkChart('roseChart', { type: 'polarArea', data: { labels: SECT, datasets: [{ data: sm.map(v => +v.toFixed(2)), backgroundColor: sm.map(v => alpha(col(aqiOf('pm25', v)), .55)), borderColor: sm.map(v => col(aqiOf('pm25', v))), borderWidth: 1 }] },
    options: baseOpts({ startAngle: -11.25, interaction: { mode: 'nearest', intersect: true }, scales: { r: { grid: { color: T.grid }, angleLines: { color: T.grid }, ticks: { color: T.text, backdropColor: 'transparent', z: 1 }, pointLabels: { display: true, centerPointLabels: false, color: T.text, font: { size: 10 } } } },
      plugins: { ...baseOpts().plugins, legend: { display: false }, tooltip: { ...baseOpts().plugins.tooltip, callbacks: { label: it => ` ${it.label}: ${it.raw} µg/m³ · ${(100 * freq[it.dataIndex] / tot).toFixed(1)}% of hours` } } } }) });
  const mx = sm.indexOf(Math.max(...sm)), mn = sm.indexOf(Math.min(...sm.filter((v, k) => freq[k] > 10)));
  $('#roseNote').innerHTML = `Dirtiest air arrives on <b style="color:var(--text)">${SECT[mx]}</b> winds (${sm[mx].toFixed(1)} µg/m³); cleanest on <b style="color:var(--text)">${SECT[mn]}</b> winds (${sm[mn].toFixed(1)} µg/m³). Most common wind: ${SECT[freq.indexOf(Math.max(...freq))]}.`;
  // boundary layer
  const bins = [0, 200, 400, 600, 800, 1000, 1500, 2000, 99999], bv = bins.slice(0, -1).map(() => []);
  for (const i of past) { const wi = W.idx.get(A.t[i]); if (wi == null) continue; const b = W.hourly.boundary_layer_height[wi], v = A.hourly.pm2_5[i]; if (b == null || v == null) continue; const k = bins.findIndex((x, j) => b >= x && b < bins[j + 1]); if (k >= 0) bv[k].push(v); }
  const bm = bv.map(a => mean(a)), labs = bins.slice(0, -1).map((b, k) => k === bins.length - 2 ? `${b}+` : `${b}–${bins[k + 1]}`);
  mkChart('blhChart', { type: 'bar', data: { labels: labs, datasets: [{ label: 'Mean PM2.5 (µg/m³)', data: bm.map(v => v == null ? null : +v.toFixed(2)), backgroundColor: bm.map(v => alpha(col(aqiOf('pm25', v)), .7)), borderRadius: 8 }] },
    options: baseOpts({ scales: { x: axis({ title: { display: true, text: 'Mixing height (m)', color: T.text } }), y: axis({ beginAtZero: true }) }, plugins: { ...baseOpts().plugins, legend: { display: false }, tooltip: { ...baseOpts().plugins.tooltip, callbacks: { label: it => ` ${it.raw} µg/m³ · ${bv[it.dataIndex].length} hours` } } } }) });
  const fi = bm.findIndex(v => v != null), la = bm.findLastIndex(v => v != null);
  if (fi >= 0 && la > fi && bm[la] > 0) $('#blhNote').innerHTML = `Shallow layer (under ${bins[fi + 1]} m): <b style="color:var(--text)">${bm[fi].toFixed(1)} µg/m³</b> on average; deep layer (${bins[la]} m+): <b style="color:var(--text)">${bm[la].toFixed(1)} µg/m³</b>` + (bm[fi] > bm[la] ? ` — <b style="color:var(--text)">${(bm[fi] / bm[la]).toFixed(1)}×</b> dirtier when the atmosphere is trapped. This is why calm nights and winter inversions are often the worst hours.` : '.');
}

/* ---------------- VALIDATION ---------------- */
function renderValidation() {
  const box = $('#valStats');
  if (!S.mon || !S.air) { box.innerHTML = '<div class="notice" style="grid-column:1/-1">Needs the monitor archive, which builds within the first hour after deployment.</div>'; return; }
  const near = byDistance().find(({ s }) => s.series.pm25 && s.series.pm25.filter(v => v != null).length > 24);
  if (!near) { box.innerHTML = '<div class="notice" style="grid-column:1/-1">No PM2.5 monitor nearby.</div>'; return; }
  const st = near.s, idx = new Map(S.air.t.map((t, i) => [t, i])), pairs = [];
  // AirNow hour HH = average over HH:00–HH:59 → compare with model at HH+1 (end of averaging hour)
  S.mon.t.forEach((t, i) => { const o = st.series.pm25[i], mi = idx.get(t + 3600e3); const m = mi != null ? S.air.hourly.pm2_5[mi] : null; if (o != null && m != null) pairs.push({ t: t + 3600e3, o, m }); });
  const n = pairs.length; if (n < 5) { box.innerHTML = '<div class="notice" style="grid-column:1/-1">Not enough overlapping hours yet.</div>'; return; }
  const mo = mean(pairs.map(p => p.o)), mm = mean(pairs.map(p => p.m));
  let sxy = 0, sxx = 0, syy = 0, se = 0, sa = 0;
  for (const p of pairs) { const a = p.o - mo, b = p.m - mm; sxy += a * b; sxx += a * a; syy += b * b; se += (p.m - p.o) ** 2; sa += Math.abs(p.m - p.o); }
  const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN, rmse = Math.sqrt(se / n), bias = mm - mo;
  S.val = { r, rmse, bias, n, st: st.name };
  box.innerHTML = [['Correlation r', isNaN(r) ? '–' : r.toFixed(2)], ['Bias (model − obs)', (bias >= 0 ? '+' : '') + bias.toFixed(1)], ['RMSE', rmse.toFixed(1)], ['Hours compared', n]].map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
  $('#valSub').innerHTML = `PM2.5 (µg/m³) at <b style="color:var(--text)">${esc(st.name)}</b> (${near.d.toFixed(0)} km from your location) vs. the CAMS model. Bias and RMSE are in µg/m³.`;
  const T = theme(), mx = Math.max(...pairs.map(p => Math.max(p.o, p.m))) * 1.05;
  mkChart('valScatter', { type: 'scatter', data: { datasets: [
    { label: 'Hourly pairs', data: pairs.map(p => ({ x: p.o, y: p.m })), backgroundColor: alpha('#5ee7ff', .5), pointRadius: 3 },
    { label: '1:1', data: [{ x: 0, y: 0 }, { x: mx, y: mx }], showLine: true, borderColor: T.text, borderDash: [5, 5], pointRadius: 0, borderWidth: 1 }] },
    options: baseOpts({ interaction: { mode: 'nearest', intersect: true }, scales: { x: axis({ min: 0, max: mx, title: { display: true, text: 'Monitor', color: T.text } }), y: axis({ min: 0, max: mx, title: { display: true, text: 'Model', color: T.text } }) } }) });
  mkChart('valLine', { type: 'line', data: { datasets: [
    { label: 'Monitor', data: pairs.map(p => ({ x: p.t, y: p.o })), borderColor: T.fg, pointRadius: 0, borderWidth: 1.6, tension: .25 },
    { label: 'Model', data: pairs.map(p => ({ x: p.t, y: p.m })), borderColor: T.acc, pointRadius: 0, borderWidth: 1.8, tension: .25 }] },
    options: baseOpts({ scales: { x: axis({ type: 'linear', min: pairs[0].t, max: pairs.at(-1).t, ticks: { color: T.text, maxTicksLimit: 7, callback: v => fmtTick.format(v) } }), y: axis({ beginAtZero: true }) },
      plugins: { ...baseOpts().plugins, tooltip: { ...baseOpts().plugins.tooltip, callbacks: { title: it => fmtFull.format(it[0].parsed.x) } } } }) });
}

/* ---------------- LIVE INTERPRETATION (rule-based briefing, rewritten on every data refresh) ---------------- */
function renderBrief() {
  const lead = $('#briefLead'); if (!lead) return;
  const a = heroState.a, dom = heroState.dom, c = a == null ? null : cat(a);
  if (a == null) { lead.textContent = 'Waiting for the latest readings…'; return; }
  const month = +new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'numeric' }).format(Date.now());
  const warm = month >= 5 && month <= 9;
  const sig = [];
  const chip = (t, a2) => `<span class="sig-chip" style="--sc:${a2 == null ? 'var(--muted)' : col(a2)}">${t}</span>`;
  const domName = dom ? dom.lab : 'PM2.5';

  // 1. where: spatial spread across nearby monitors
  let near = [];
  if (S.mon) {
    const li = S.mon.latestIdx;
    near = byDistance().filter(o => o.d <= 40).map(o => ({ ...o, r: latestOf(o.s, 'aqi', li) })).filter(o => o.r);
    if (near.length >= 2) {
      const so = [...near].sort((x, y) => y.r.v - x.r.v), hi = so[0], lo = so.at(-1), spread = hi.r.v - lo.r.v;
      const kind = spread < 15 ? ['Uniform', 'Conditions are similar everywhere, which is typical of a regional air mass rather than a local source.'] : spread < 40 ? ['Local differences', 'Moderate site-to-site differences, usually from traffic corridors and other local sources.'] : ['Hot spot', 'Large differences between sites; a nearby source or smoke plume is probably affecting some monitors.'];
      sig.push({ k: 'Across the area', s: chip(kind[0], hi.r.v), t: `${near.length} monitors within 40 km are reporting. AQI ranges from <b>${lo.r.v}</b> at ${esc(lo.s.name)} to <b>${hi.r.v}</b> at ${esc(hi.s.name)}. ${kind[1]}${/near road/i.test(hi.s.name) ? ' The highest reading is at a near-road monitor, which points to vehicle exhaust.' : ''}` });
      // 2. trend over 6 h
      const avg = i => mean(near.map(o => stnAQI(o.s, i)));
      const nowA = avg(li), prevA = avg(li - 6);
      if (nowA != null && prevA != null) {
        const d = nowA - prevA, tr = Math.abs(d) < 4 ? ['→ Steady', 'about the same as'] : d > 0 ? ['↑ Rising', 'higher than'] : ['↓ Falling', 'lower than'];
        sig.push({ k: 'Last 6 hours', s: chip(tr[0], nowA), t: `The average across nearby monitors is AQI <b>${Math.round(nowA)}</b>, ${tr[1]} six hours ago (${Math.round(prevA)}).${d > 8 ? ' Pollution is building; watch the next few hours.' : d < -8 ? ' Air is clearing.' : ''}` });
      }
    }
  }
  // 3. weather & dispersion
  if (S.wx && S.air) {
    const W = S.wx, w = W.current, t0 = S.air.t[S.air.nowI], i0 = W.idx.get(t0) ?? 0;
    const nxt = (k, n) => W.hourly[k].slice(i0, i0 + n).filter(v => v != null);
    const blh = W.hourly.boundary_layer_height[i0], blhMin = Math.min(...nxt('boundary_layer_height', 12)), rain = Math.max(0, ...nxt('precipitation_probability', 12));
    const ws = w.wind_speed_10m, sec = SECT[sector(w.wind_direction_10m)];
    const disp = (ws < 4 && blh < 400) ? ['Stagnant', 'Light winds under a shallow mixing layer: pollution emitted near the ground stays near the ground and can accumulate.'] : (ws >= 10 || blh > 1200) ? ['Well ventilated', 'Wind and a deep mixing layer are spreading pollution out, which keeps concentrations down.'] : ['Moderate mixing', 'Moderate wind and mixing; local emissions disperse slowly.'];
    const from = /^(S|SSW|SW|WSW)$/.test(sec) ? ' from the southwest, along the Washington–Baltimore I-95 corridor, which often carries urban and regional pollution' : /^(W|WNW|NW|NNW|N)$/.test(sec) ? ' from the west and northwest, usually cleaner air from rural Maryland and Pennsylvania' : /^(E|ESE|SE|SSE)$/.test(sec) ? ' off the Chesapeake Bay' : ' from the northeast';
    sig.push({ k: 'Weather', s: chip(disp[0], disp[0] === 'Stagnant' ? 101 : disp[0] === 'Moderate mixing' ? 60 : 20), t: `Wind ${Math.round(ws)} mph${from}. Mixing height ${Math.round(blh)} m now${blhMin < 300 && blh >= 300 ? `, dropping to about ${Math.round(blhMin)} m in the next 12 h (an overnight inversion)` : ''}. ${disp[1]}${rain >= 50 ? ` Rain is likely (up to ${rain}%), which will help wash particles out.` : ''}` });
  }
  // 4. pollutant context
  const ctx = /O₃/.test(domName) ? (warm ? 'Ozone forms in sunlight from traffic and industrial emissions; it usually peaks mid-afternoon and falls after sunset.' : 'Ozone leads, but in the cool season it stays well below levels of concern; most of what is measured is regional background.')
    : /NO₂/.test(domName) ? 'Nitrogen dioxide comes mainly from vehicles and is highest near highways during rush hours.'
    : (warm ? 'Fine particles lead. In summer these often come from regional haze or wildfire smoke carried long distances.' : 'Fine particles lead. In the cold season they build up overnight under inversions, from traffic, heating and wood burning.');
  sig.push({ k: 'Main pollutant', s: chip(domName, a), t: ctx });
  // 5. outlook (model), adjusted for known model bias
  if (S.air) {
    const A = S.air, i0 = A.nowI, seg = A.hourly.us_aqi.slice(i0, i0 + 24), pk = Math.max(...seg.filter(v => v != null)), pi = seg.indexOf(pk);
    const days = new Map(); A.t.forEach((t, i) => { if (t < Date.now()) return; const d = lp(t).day, v = A.hourly.us_aqi[i]; if (v == null) return; const o = days.get(d) || { v: -1, t }; if (v > o.v) { o.v = v; o.t = t; } days.set(d, o); });
    const worst = [...days.values()].slice(0, 5).sort((x, y) => y.v - x.v)[0];
    let adj = '';
    if (S.val && S.val.n > 24 && Math.abs(S.val.bias) >= 1.5) adj = ` Over the past week the forecast model has run <b>${S.val.bias > 0 ? '+' : ''}${S.val.bias.toFixed(1)} µg/m³</b> ${S.val.bias > 0 ? 'above' : 'below'} the monitors for PM2.5, so real values are likely ${S.val.bias > 0 ? 'lower' : 'higher'} than forecast.`;
    sig.push({ k: 'Next 24 hours', s: chip(cat(pk).name.replace('Unhealthy for Sensitive Groups', 'USG'), pk), t: `The forecast peaks at AQI <b>${pk}</b> (${cat(pk).name.toLowerCase()}) around ${fmtHM.format(A.t[i0 + pi])}.${worst ? ` The worst day of the next five looks like <b>${fmtDay.format(worst.t).split(',')[0]}</b>, peaking near AQI ${worst.v}.` : ''}${adj}` });
  }
  // 6. confidence
  if (S.mon) {
    const age = (Date.now() - (S.mon.t[S.mon.latestIdx] + 3600e3)) / 3.6e6, n = near.length;
    const conf = age < 2.5 && n >= 4 ? ['High', 20] : age < 6 && n >= 2 ? ['Medium', 60] : ['Low', 120];
    sig.push({ k: 'Data confidence', s: chip(conf[0], conf[1]), t: `Latest monitor hour is ${age < 1.5 ? 'current' : Math.round(age) + ' h old'} from ${n} nearby sites${S.val && S.val.n > 24 ? `; the forecast model has tracked them with r = ${S.val.r.toFixed(2)} this week` : ''}. AirNow data are preliminary.` });
  }
  const where = S.loc.name === HOME.name ? 'Baltimore' : esc(S.loc.name);
  lead.innerHTML = `Air quality in ${where} is <b style="color:${col(a)}">${c.name.toLowerCase()}</b> (AQI ${a}), driven by ${domName}. ${c.g}${a > 50 ? ` <b>Sensitive groups:</b> ${c.s}` : ''}`;
  $('#briefSig').innerHTML = sig.map(x => `<div class="sig"><div class="sig-k">${x.k}${x.s}</div><p>${x.t}</p></div>`).join('');
  $('#briefTime').innerHTML = `<span class="dot live"></span>Written ${fmtFull.format(Date.now())}`;
  $('#briefFoot').textContent = 'Generated automatically from live EPA monitor readings, weather and the CAMS forecast, using fixed rules described in Methods (C9). It rewrites itself every time new data arrive (every 15 minutes).';
}

/* ---------------- REGION ---------------- */
const CITIES = [['Baltimore', 39.2904, -76.6122], ['Towson', 39.4015, -76.6019], ['Columbia', 39.2037, -76.861], ['Annapolis', 38.9784, -76.4922], ['Washington, DC', 38.9072, -77.0369], ['Frederick', 39.4143, -77.4105],
  ['Hagerstown', 39.6418, -77.72], ['Wilmington, DE', 39.7391, -75.5398], ['Philadelphia', 39.9526, -75.1652], ['Harrisburg', 40.2732, -76.8867], ['Richmond', 37.5407, -77.436], ['Ocean City', 38.3365, -75.0849]];
async function renderRegion() {
  try {
    const la = CITIES.map(c => c[1]).join(','), lo = CITIES.map(c => c[2]).join(',');
    const r = await getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${la}&longitude=${lo}&hourly=us_aqi&current=us_aqi,us_aqi_pm2_5,us_aqi_ozone&forecast_days=4&timeformat=unixtime&timezone=${encodeURIComponent(TZ)}`);
    const list = Array.isArray(r) ? r : [r], today = lp(Date.now()).day;
    const rows = list.map((d, k) => {
      const byDay = new Map(), t = d.hourly.time.map(x => x * 1000), now = Date.now(), bars = [];
      t.forEach((x, i) => { const day = lp(x).day; if (day < today) return; const v = d.hourly.us_aqi[i]; if (v == null) return; byDay.set(day, Math.max(byDay.get(day) ?? 0, v)); });
      for (let i = 0; i < t.length; i += 6) if (t[i] >= now - 3 * 3.6e6 && bars.length < 12) { const w = d.hourly.us_aqi.slice(i, i + 6).filter(v => v != null); if (w.length) bars.push(Math.max(...w)); }
      const peaks = [...byDay.values()].slice(0, 3), c = d.current, dom = (c.us_aqi_ozone ?? 0) > (c.us_aqi_pm2_5 ?? 0) ? 'O₃' : 'PM2.5';
      return { name: CITIES[k][0], dist: km(39.2904, -76.6122, CITIES[k][1], CITIES[k][2]), now: c.us_aqi, dom, peaks, bars };
    }).sort((a, b) => a.dist - b.dist);
    const ch = a => `<span class="chip" style="background:${col(a)};color:${ink(col(a))}">${a ?? '–'}</span>`;
    const dn = [0, 1, 2].map(k => k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : fmtDay.format(Date.now() + 2 * 864e5).split(',')[0]);
    $('#regTable').innerHTML = `<thead><tr><th>City</th><th class="hide-sm">From Baltimore</th><th>Now</th><th class="hide-sm">Driver</th>${dn.map(d => `<th>${d}</th>`).join('')}<th class="hide-sm">Next 72 h</th></tr></thead><tbody>` +
      rows.map(o => `<tr><td><b>${o.name}</b></td><td class="hide-sm muted mono">${o.dist < 1 ? '—' : Math.round(o.dist * 0.621) + ' mi'}</td><td>${ch(o.now)}</td><td class="hide-sm muted">${o.dom}</td>${[0, 1, 2].map(k => `<td>${ch(o.peaks[k])}</td>`).join('')}
        <td class="hide-sm"><div class="mini">${o.bars.map(v => `<i title="${v}" style="height:${Math.max(3, Math.min(26, v / 4))}px;background:${col(v)}"></i>`).join('')}</div></td></tr>`).join('') + '</tbody>';
  } catch (e) { $('#regTable').innerHTML = '<tbody><tr><td class="muted">Regional data unavailable right now.</td></tr></tbody>'; }
}

/* ---------------- ABOUT / downloads ---------------- */
function renderAqiTable() {
  const rng = ['0–50', '51–100', '101–150', '151–200', '201–300', '301+'], pm = ['0–9.0', '9.1–35.4', '35.5–55.4', '55.5–125.4', '125.5–225.4', '225.5+'];
  $('#aqiTable').innerHTML = '<tr><th>AQI</th><th>Category</th><th>PM2.5 µg/m³ (24 h)</th></tr>' + CATS.map((c, k) => `<tr><td class="mono">${rng[k]}</td><td><span class="sw" style="background:${S.hc ? c.hc : c.c}"></span>${c.name}</td><td class="mono">${pm[k]}</td></tr>`).join('');
}
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const isoLocal = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
$('#dlModel').onclick = () => {
  if (!S.air) return;
  const av = AIRV.split(','), wv = WXV.split(',');
  let s = ['time_local', 'is_forecast', ...av, ...wv].join(',') + '\n';
  S.air.t.forEach((t, i) => { const wi = S.wx.idx.get(t); s += [isoLocal.format(t), t > Date.now() ? 1 : 0, ...av.map(k => S.air.hourly[k][i] ?? ''), ...wv.map(k => wi == null ? '' : S.wx.hourly[k][wi] ?? '')].join(',') + '\n'; });
  download(`baltimore-air-model-${S.loc.lat}_${S.loc.lon}.csv`, s);
};
$('#dlMon').onclick = () => {
  if (!S.mon) return toast('Monitor archive not available yet');
  const keys = ['pm25', 'pm25_aqi', 'o3', 'o3_aqi', 'no2', 'no2_aqi', 'pm10', 'pm10_aqi', 'co', 'so2'];
  let s = ['time_utc', 'aqsid', 'site', 'lat', 'lon', ...keys].join(',') + '\n';
  S.mon.hours.forEach((h, i) => S.mon.stations.forEach(st => { const v = keys.map(k => sv(st, k, i)); if (v.every(x => x == null)) return; s += [h, st.id, `"${st.name}"`, st.lat, st.lon, ...v.map(x => x ?? '')].join(',') + '\n'; }));
  download('baltimore-air-monitors-7d.csv', s);
};

/* ---------------- location & theme ---------------- */
async function setLocation(lat, lon, name) {
  S.loc = { lat, lon, name }; store.set('ba-loc', S.loc);
  $('#locPill').textContent = name;
  if (map) drawYou();
  toast('Loading data for ' + name + '…', 1500);
  try { await loadModel(); } catch (e) { toast('Model data failed to load — try again'); return; }
  renderNow(); renderTimeline(); renderPlan(); renderPatterns(); renderValidation(); renderBrief();
}
$('#geoBtn').onclick = () => {
  if (!navigator.geolocation) return toast('Geolocation not available');
  navigator.geolocation.getCurrentPosition(p => setLocation(+p.coords.latitude.toFixed(4), +p.coords.longitude.toFixed(4), 'My location'), () => toast('Location permission denied'), { timeout: 10000 });
};
$('#resetLoc').onclick = () => setLocation(HOME.lat, HOME.lon, HOME.name);
seg($('#nowSrc'), v => { if (v === 'mon' && !S.mon) { toast('Monitor archive not available yet'); return; } S.nowSrc = v; renderNow(); });
$('#themeBtn').onclick = () => {
  const r = document.documentElement, t = r.dataset.theme === 'light' ? 'dark' : 'light';
  r.dataset.theme = t; themeIcon(); try { localStorage.setItem('ba-theme', t); } catch (e) {}
  rerenderAll();
};
function rerenderAll() {
  if (S.air) { renderNow(); renderTimeline(); renderPlan(); renderPatterns(); renderValidation(); renderBrief(); }
  renderMap(); renderAqiTable(); renderRegion();
  if (S.selStn) selectStation(S.selStn);
}

/* ---------------- boot ---------------- */
function themeIcon() { $('#themeBtn').innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor"/></svg>'; }
themeIcon();
function motion() {
  const els = $$('main .card, main .sec-head');
  if (!RM && 'IntersectionObserver' in window) {
    els.forEach(e => e.classList.add('reveal'));
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach(e => io.observe(e));
  }
  document.addEventListener('pointermove', e => { const c = e.target.closest && e.target.closest('.card'); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); }, { passive: true });
  const links = $$('nav.links a'), secs = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const nio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-45% 0px -50% 0px' });
  secs.forEach(s => nio.observe(s));
}
function anchors() {
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const id = a.getAttribute('href').slice(1), el = id ? document.getElementById(id) : null; if (!el) return;
    e.preventDefault(); el.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
  });
}
async function boot() {
  const B = window.BootUI || { start() {}, ok() {}, fail() {}, finish(cb) { cb && cb(); } };
  anchors(); if (location.hash) history.replaceState(null, '', location.pathname + location.search); window.scrollTo(0, 0);
  // after the loader: a link from elsewhere (e.g. …/Baltimore-air/#about) opens that section once; a refresh opens at the top
  window.__afterBoot = () => {
    if (!window.__deep) { window.scrollTo(0, 0); return; }
    const id = window.__deep; window.__deep = null;
    const go = () => { const el = document.getElementById(id); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 70, behavior: 'instant' }); };
    go(); setTimeout(go, 600);
  };
  Chart.defaults.font.family = "'IBM Plex Mono', ui-monospace, monospace"; Chart.defaults.font.size = 11;
  skeleton(); motion(); clock(); Sat.init();
  $('#locPill').textContent = S.loc.name;
  renderAqiTable(); bindMap(); bindTimeline(); initMap();
  B.start('mon');
  await loadMon();
  if (S.mon) {
    $('#timeSlider').max = S.mon.t.length - 1; $('#timeSlider').value = S.tIdx;
    const li = S.mon.latestIdx, cl = a => a == null ? '#6c7a8c' : CATS[catIdx(a)].c;
    const pts = S.mon.stations.map(s => { const v = ['pm25_aqi', 'o3_aqi', 'no2_aqi', 'pm10_aqi'].map(k => s.series[k] && s.series[k][li]).filter(x => x != null); return { lon: s.lon, lat: s.lat, c: cl(v.length ? Math.max(...v) : null) }; });
    if (B.dots) B.dots(pts);
    B.ok('mon', S.mon.stations.length + ' monitors reporting · latest hour ' + fmtFull.format(S.mon.t[li] + 3600e3));
  }
  else B.fail('mon', 'monitor feed delayed');
  B.start('map');
  renderMap(); renderMonList(); renderTicker(); Sat.mark();
  B.ok('map', 'Census boundaries · NASA GIBS imagery');
  B.start('model');
  let ok = false;
  for (let a = 0; a < 3 && !ok; a++) {
    try { await loadModel(); ok = true; }
    catch (e) { if (a < 2) { if (B.note) B.note('Forecast server busy · retrying (' + (a + 1) + '/2)'); await new Promise(r => setTimeout(r, a ? 4000 : 1500)); } }
  }
  if (!ok) { B.fail('model', 'retrying in 30 s'); B.finish(window.__afterBoot); toast('The forecast is taking longer than usual. Trying again shortly.'); setTimeout(boot, 30000); return; }
  B.ok('model', S.modelSnap ? 'Forecast server busy · using this hour’s saved copy' : 'CAMS model · ' + (S.air.t.length / 24 | 0) + ' days of hourly data');
  B.start('calc'); await new Promise(r => setTimeout(r, 30));
  renderNow(); renderTimeline(); renderPlan(); renderPatterns();
  B.ok('calc', 'EPA 2024 AQI breakpoints · 5-day outlook');
  B.start('val'); await new Promise(r => setTimeout(r, 30));
  renderValidation(); renderRegion();
  B.ok('val', S.val && S.val.r != null ? 'Forecast vs monitors this week: r = ' + (+S.val.r).toFixed(2) : 'Validation ready');
  B.start('brief'); await new Promise(r => setTimeout(r, 30));
  renderBrief();
  B.ok('brief', 'Briefing written for ' + fmtFull.format(Date.now()));
  B.finish(window.__afterBoot);
  setInterval(async () => {
    if (document.hidden) return;
    await loadMon(); if (S.mon) $('#timeSlider').max = S.mon.t.length - 1;
    try { await loadModel(); } catch (e) {}
    renderNow(); renderMap(); renderTimeline(); renderPlan(); renderValidation(); renderTicker(); Sat.mark(); renderBrief();
  }, 15 * 60 * 1000);
}
boot();
})();
