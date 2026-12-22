'use strict';
{
/* ================= Konfiguration ================= */
const MODELS = [
  {id:'dwd_mosmix',               name:'DWD MOSMIX',    note:'Stationsvorhersage des DWD, statistisch an Messwerten korrigiert', c:'#0f9d58', on:true, w:[2, 1.5], src:'mosmix'},
  {id:'dwd_icon_seamless',        name:'DWD ICON',      note:'Deutscher Wetterdienst, bis 2 km fein',      c:'#e4572e', on:true,  w:[2, 1]},
  {id:'ecmwf_ifs',                name:'ECMWF',         note:'Europäisches Zentrum, 9 km, gilt als bestes Globalmodell', c:'#2f80ed', on:true, w:[1, 2]},
  {id:'meteoswiss_icon_seamless', name:'MeteoSwiss',    note:'Schweiz, sehr fein im Alpenraum, ca. 5 Tage', c:'#d6336c', on:true, w:[2, 1]},
  {id:'geosphere_seamless',       name:'GeoSphere AT',  note:'Österreich, AROME-Modell, danach ECMWF',      c:'#12a594', on:true,  w:[2, 1]},
  {id:'meteofrance_seamless',     name:'Météo-France',  note:'AROME/ARPEGE, ca. 4 Tage',                    c:'#7b61ff', on:true,  w:[1, 1]},
  {id:'ncep_gfs_seamless',        name:'NOAA GFS',      note:'USA, global, 16 Tage, in Europa meist am schwächsten', c:'#a1785c', on:false, w:[.5, .5]},
  {id:'ukmo_seamless',            name:'UK Met Office', note:'Großbritannien, global 10 km, meist zweitbestes Globalmodell', c:'#e0a100', on:true, w:[1, 1]},
  {id:'knmi_seamless',            name:'KNMI',          note:'Niederlande, Harmonie-AROME Europa',          c:'#3d9a50', on:false, w:[1, 1]},
  {id:'cmc_gem_seamless',         name:'GEM Kanada',    note:'Kanada, global',                              c:'#6b7f8e', on:false, w:[1, 1]},
];
const HOURLY = 'temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,is_day,sunshine_duration';
const DAILY  = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,sunrise,sunset,sunshine_duration';
const DEFAULT_LOC = {name:'Egmating', sub:'Oberbayern', lat:48.0036, lon:11.7969};
const STALE_MIN = 20;
const GPS_MIN = 10;   // Standort höchstens alle 10 Minuten neu bestimmen
const ENS_MODELS = ['dwd_icon_seamless_eps', 'ecmwf_ifs025_ensemble'];
const RAIN_MM = 0.1;
const DAYS = 14;      // Vorhersagetage (ab Tag 11 rechnet praktisch nur noch ECMWF)
const SHORT_H = 48;   // bis hierhin zählen die Regionalmodelle doppelt, danach ECMWF

/* ================= Speicher ================= */
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch{ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch{} }
};
let favs = store.get('wx.favs', [DEFAULT_LOC]);
if(!favs.length) favs = [DEFAULT_LOC];
// cur = -1 bedeutet: aktueller Ort per GPS
let cur = store.get('wx.cur', navigator.geolocation ? -1 : 0);
if(cur >= favs.length) cur = 0;
let gpsLoc = store.get('wx.gps', null);
let sel = store.get('wx.sel', null);   // null = alle Modelle, sonst Liste der angezeigten Modelle
// gespeicherte Auswahl mit Standardwerten ergänzen (neue Modelle sind sonst unsichtbar aus)
// Reihenfolge der Modelle (Einstellungen): bestimmt Leiste, Listen, Einzellinien und Werte-Kästchen
const MODEL_DEFAULT = MODELS.map(m => m.id);
function sortModels(order){
  const r = id => { const i = order.indexOf(id); return i < 0 ? 100 + MODEL_DEFAULT.indexOf(id) : i; };
  MODELS.sort((a, b) => r(a.id) - r(b.id));
}
sortModels(store.get('wx.modelOrder', []));
const modelRank = id => MODELS.findIndex(m => m.id === id);
let modelOn = {...Object.fromEntries(MODELS.map(m => [m.id, m.on])), ...store.get('wx.models', {})};
let weighted = store.get('wx.weighted', true);
let data = null;
// 48 Stunden: zugeschaltete Grafiken unter der Temperatur (früher Reiter: alte Auswahl übernehmen)
const ADDONS = ['rain', 'cloud', 'wind', 'uv'];
let addons = store.get('wx.addons', null);
if(!Array.isArray(addons)){ const t = store.get('wx.tab', 'temp'); addons = ADDONS.includes(t) ? [t] : []; }
let design = store.get('wx.design', '');   // '' = Standard, 'edel', 'clean' (wird schon in index.html angewendet)
let dayView = store.get('wx.dayView', 'list');   // 'list' oder 'strip' (Verlauf mit Regen und Sonne)
let alerts = null;   // {key, at, list, loc, error}

const $ = id => document.getElementById(id);
// Netzabrufe mit Zeitlimit: nach dem Aufwachen der App hängen alte Verbindungen auf dem iPhone sonst endlos
const fetch = (url, opt = {}) => {
  if(opt.signal) return window.fetch(url, opt);
  const c = new AbortController(), t = setTimeout(() => c.abort(), opt.timeout || 15000);
  return window.fetch(url, {...opt, signal: c.signal}).finally(() => clearTimeout(t));
};
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), ms))]);
const TILES = {};   // Kacheln „Auf einen Blick“: key → {label, value, sub, col, …}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r0 = v => v == null ? '–' : Math.round(v);
const fmt1 = v => v == null ? '–' : (Math.round(v*10)/10).toLocaleString('de-DE');
const activeModels = () => MODELS.filter(m => modelOn[m.id]);

/* ================= Wettercodes (WMO) ================= */
function cond(code){
  if(code == null) return {t:'–', k:'cloud'};
  if(code === 0) return {t:'Klar', k:'clear'};
  if(code === 1) return {t:'Überwiegend klar', k:'mostly'};
  if(code === 2) return {t:'Teils bewölkt', k:'partly'};
  if(code === 3) return {t:'Bedeckt', k:'cloud'};
  if(code === 45 || code === 48) return {t:'Nebel', k:'fog'};
  if(code >= 51 && code <= 55) return {t:'Nieselregen', k:'drizzle'};
  if(code === 56 || code === 57) return {t:'Gefrierender Niesel', k:'sleet'};
  if(code === 61) return {t:'Leichter Regen', k:'drizzle'};
  if(code === 63) return {t:'Regen', k:'rain'};
  if(code === 65) return {t:'Starker Regen', k:'rain'};
  if(code === 66 || code === 67) return {t:'Gefrierender Regen', k:'sleet'};
  if(code === 71) return {t:'Leichter Schneefall', k:'snow'};
  if(code === 73) return {t:'Schneefall', k:'snow'};
  if(code === 75 || code === 77) return {t:'Starker Schneefall', k:'snow'};
  if(code === 80) return {t:'Leichte Schauer', k:'shower'};
  if(code === 81 || code === 82) return {t:'Regenschauer', k:'shower'};
  if(code === 85 || code === 86) return {t:'Schneeschauer', k:'snow'};
  if(code === 68 || code === 69) return {t:'Schneeregen', k:'sleet'};
  if(code === 96 || code === 99) return {t:'Gewitter mit Hagel', k:'storm'};
  if(code >= 95) return {t:'Gewitter', k:'storm'};
  return {t:'Bewölkt', k:'cloud'};
}
function skyClass(k, day){
  const g = {clear:'clear', mostly:'clear', partly:'cloud', cloud:'cloud', fog:'cloud', drizzle:'rain', rain:'rain', shower:'rain', sleet:'rain', snow:'snow', storm:'storm'}[k] || 'cloud';
  return `sky-${day ? 'day' : 'night'}-${g}`;
}

/* ================= Wetter-Symbole (SVG) ================= */
const SUN = (cx, cy, r) => {
  let rays = '';
  for(let i = 0; i < 8; i++){
    const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    rays += `<line x1="${cx + c*(r+5)}" y1="${cy + s*(r+5)}" x2="${cx + c*(r+11)}" y2="${cy + s*(r+11)}"/>`;
  }
  return `<g stroke="#ffc22e" stroke-width="4" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gSun)"/>`;
};
const MOON = (cx, cy, r) => `<path d="M${cx + r*.35} ${cy - r} a${r} ${r} 0 1 0 ${r*.75} ${r*1.55} a${r*.82} ${r*.82} 0 0 1 -${r*.75} -${r*1.55}z" fill="url(#gMoon)"/>`;
const CLOUD = (x, y, s, dark) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M14 46h44a14 14 0 0 0 1-28 20 20 0 0 0-38-3A15 15 0 0 0 14 46z" fill="${dark ? 'url(#gCloudD)' : 'url(#gCloud)'}"/><path d="M14 46h44a14 14 0 0 0 6-2H18a15 15 0 0 1-4-.4z" fill="rgba(60,80,110,.18)"/></g>`;
const DROPS = (n, color) => {
  let o = '';
  for(let i = 0; i < n; i++){ const x = 34 + i*14; o += `<path d="M${x} 80 l-5 11" stroke="${color}" stroke-width="4.5" stroke-linecap="round"/>`; }
  return o;
};
const FLAKES = n => {
  let o = '';
  for(let i = 0; i < n; i++){ const x = 36 + i*15, y = 84 + (i % 2)*7; o += `<g stroke="#fff" stroke-width="2.6" stroke-linecap="round"><line x1="${x-5}" y1="${y}" x2="${x+5}" y2="${y}"/><line x1="${x-2.5}" y1="${y-4.3}" x2="${x+2.5}" y2="${y+4.3}"/><line x1="${x-2.5}" y1="${y+4.3}" x2="${x+2.5}" y2="${y-4.3}"/></g>`; }
  return o;
};
const DEFS = `<defs>
<radialGradient id="gSun" cx=".4" cy=".35"><stop offset="0" stop-color="#fff2a8"/><stop offset="1" stop-color="#ffb21e"/></radialGradient>
<linearGradient id="gMoon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffbe6"/><stop offset="1" stop-color="#d9d2b0"/></linearGradient>
<linearGradient id="gCloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d7e2ef"/></linearGradient>
<linearGradient id="gCloudD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9c6d6"/><stop offset="1" stop-color="#7d8ea5"/></linearGradient>
</defs>`;
function iconSVG(code, day = true){
  const k = cond(code).k;
  const celestial = (x, y, r) => day ? SUN(x, y, r) : MOON(x, y, r);
  let b = '';
  switch(k){
    case 'clear':   b = day ? SUN(56, 52, 22) : MOON(56, 52, 26); break;
    case 'mostly':  b = celestial(48, 40, 18) + CLOUD(40, 44, .78); break;
    case 'partly':  b = celestial(40, 36, 17) + CLOUD(22, 36, 1.05); break;
    case 'cloud':   b = CLOUD(4, 18, .95, true) + CLOUD(22, 30, 1.05); break;
    case 'fog':     b = CLOUD(18, 14, 1.05) + `<g stroke="#e8eef5" stroke-width="5" stroke-linecap="round"><line x1="22" y1="78" x2="92" y2="78"/><line x1="32" y1="92" x2="102" y2="92"/></g>`; break;
    case 'drizzle': b = CLOUD(18, 18, 1.05) + DROPS(3, '#8fc4ff'); break;
    case 'rain':    b = CLOUD(18, 18, 1.05, true) + DROPS(5, '#5aa2ff'); break;
    case 'shower':  b = celestial(36, 30, 15) + CLOUD(22, 22, 1.0) + DROPS(3, '#5aa2ff'); break;
    case 'sleet':   b = CLOUD(18, 18, 1.05, true) + DROPS(2, '#8fc4ff') + FLAKES(2).replace(/36/g,'64'); break;
    case 'snow':    b = CLOUD(18, 18, 1.05) + FLAKES(4); break;
    case 'storm':   b = CLOUD(18, 16, 1.05, true) + `<path d="M62 66 l-12 20 h11 l-7 18 20-26 h-11 l8-12z" fill="#ffd02e" stroke="#c98a00" stroke-width="1.5" stroke-linejoin="round"/>`; break;
  }
  return `<svg viewBox="0 0 112 112" aria-hidden="true">${DEFS}${b}</svg>`;
}

/* ================= Statistik ================= */
const vals = arr => arr.filter(v => v != null && !Number.isNaN(v));
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const median = a => { if(!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2; };
function modeCode(codes){
  // Häufigster Wettercode; bei Gleichstand der "schwerere" (höhere) Code
  const cnt = {};
  codes.forEach(c => cnt[c] = (cnt[c] || 0) + 1);
  let best = null, bc = -1;
  for(const [c, n] of Object.entries(cnt)){ const ci = +c; if(n > bc || (n === bc && ci > best)){ best = ci; bc = n; } }
  return best;
}
function circMean(degs){
  if(!degs.length) return null;
  let x = 0, y = 0;
  degs.forEach(d => { x += Math.cos(d * Math.PI / 180); y += Math.sin(d * Math.PI / 180); });
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

/* Gewicht eines Modells je nach Vorlaufzeit (Stunden ab jetzt) */
function weight(id, lead){
  if(!weighted) return 1;
  if(autoW && LW?.[id]) return LW[id][lead < SHORT_H ? 0 : 1];   // eigene Trefferquote am Ort
  const m = MODELS.find(x => x.id === id);
  return m?.w ? m.w[lead < SHORT_H ? 0 : 1] : 1;
}
/* Gewichtetes Mittel; vs und ws sind gleich lang, null-Werte zählen nicht */
function wmean(vs, ws){
  let s = 0, n = 0;
  vs.forEach((v, k) => { if(v != null && !Number.isNaN(v)){ s += v * ws[k]; n += ws[k]; } });
  return n ? s / n : null;
}
function wmode(codes, ws){
  const cnt = {};
  codes.forEach((c, k) => { if(c != null) cnt[c] = (cnt[c] || 0) + ws[k]; });
  let best = null, bc = -1;
  for(const [c, n] of Object.entries(cnt)){ const ci = +c; if(n > bc + 1e-9 || (Math.abs(n - bc) < 1e-9 && ci > best)){ best = ci; bc = n; } }
  return best;
}

/* ================= Daten laden ================= */
async function fetchModel(loc, id){
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude: loc.lat, longitude: loc.lon, hourly: HOURLY, daily: DAILY,
    models: id, timezone: 'auto', forecast_days: DAYS, wind_speed_unit: 'kmh'
  });
  const r = await fetch(u);
  if(!r.ok) throw new Error(id + ': HTTP ' + r.status);
  return r.json();
}

const curLoc = () => cur === -1 ? gpsLoc : favs[cur];

/* Ortsname zu Koordinaten (nur für den GPS-Standort) */
async function reverseName(lat, lon){
  try{
    const u = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
    u.search = new URLSearchParams({latitude: lat, longitude: lon, localityLanguage: 'de'});
    const j = await (await fetch(u)).json();
    const name = j.city || j.locality;
    if(name) return {name, sub: [j.principalSubdivision, j.countryName].filter(Boolean).join(', ')};
  }catch{}
  try{
    const u = new URL('https://nominatim.openstreetmap.org/reverse');
    u.search = new URLSearchParams({lat, lon, format: 'jsonv2', zoom: 12, 'accept-language': 'de'});
    const a = (await (await fetch(u)).json()).address || {};
    const name = a.village || a.town || a.city || a.municipality;
    if(name) return {name, sub: [a.county, a.state].filter(Boolean).join(', ')};
  }catch{}
  return {name: 'Aktueller Ort', sub: `${lat.toFixed(2)}, ${lon.toFixed(2)}`};
}
function locate(){
  return new Promise((ok, fail) => {
    if(!navigator.geolocation) return fail(new Error('kein GPS'));
    navigator.geolocation.getCurrentPosition(async p => {
      // auf ca. 1 km runden: schont den Zwischenspeicher und verrät nicht die Hausnummer
      const lat = Math.round(p.coords.latitude * 100) / 100, lon = Math.round(p.coords.longitude * 100) / 100;
      const same = gpsLoc && gpsLoc.lat === lat && gpsLoc.lon === lon;
      const nm = same ? gpsLoc : await reverseName(lat, lon);
      gpsLoc = {name: nm.name, sub: nm.sub, lat, lon, at: Date.now()};
      store.set('wx.gps', gpsLoc);
      ok(gpsLoc);
    }, fail, {timeout: 12000, maximumAge: GPS_MIN * 60e3});
  });
}

/* DWD MOSMIX über Bright Sky: stündliche Stationsvorhersage */
async function fetchMosmix(loc){
  const now = new Date(); now.setMinutes(0, 0, 0);
  const end = new Date(now.getTime() + 10 * 86400e3);
  const u = new URL('https://api.brightsky.dev/weather');
  u.search = new URLSearchParams({lat: loc.lat, lon: loc.lon, date: now.toISOString(), last_date: end.toISOString(), max_dist: 50000});
  const r = await fetch(u);
  if(!r.ok) throw new Error('MOSMIX: HTTP ' + r.status);
  const j = await r.json();
  if(!j.weather?.length) throw new Error('MOSMIX: keine Station in der Nähe');
  return j;
}
/* Bright-Sky-Antwort in dasselbe Format wie Open-Meteo bringen */
function mosmixToOM(j, off, times, days){
  const fc = new Set((j.sources || []).filter(x => x.observation_type === 'forecast').map(x => x.id));
  const byKey = new Map();
  j.weather.forEach(w => {
    if(fc.size && !fc.has(w.source_id)) return;   // nur Vorhersage, keine Messwerte
    byKey.set(new Date(Date.parse(w.timestamp) + off * 1000).toISOString().slice(0, 16), w);
  });
  const rec = times.map(t => byKey.get(t) || null);
  const f = fn => rec.map(w => w ? fn(w) : null);
  const code = w => {
    const pr = w.precipitation ?? 0, c = w.condition;
    if(c === 'thunderstorm') return 95;
    if(c === 'hail') return 96;
    if(c === 'snow') return pr >= 1 ? 73 : 71;
    if(c === 'sleet') return 68;
    if(c === 'rain') return pr >= 4 ? 65 : pr >= 1 ? 63 : 61;
    if(c === 'fog') return 45;
    const cc = w.cloud_cover;
    return cc == null ? null : cc < 12 ? 0 : cc < 40 ? 1 : cc < 75 ? 2 : 3;
  };
  const hourly = {
    time: times,
    temperature_2m: f(w => w.temperature),
    apparent_temperature: times.map(() => null),
    precipitation: f(w => w.precipitation),
    snowfall: f(w => w.condition === 'snow' ? (w.precipitation ?? 0) * 0.7 : 0),
    weather_code: f(code),
    cloud_cover: f(w => w.cloud_cover),
    wind_speed_10m: f(w => w.wind_speed),
    wind_gusts_10m: f(w => w.wind_gust_speed),
    wind_direction_10m: f(w => w.wind_direction),
    relative_humidity_2m: f(w => w.relative_humidity),
    is_day: f(w => /-night$/.test(w.icon || '') ? 0 : /-day$/.test(w.icon || '') ? 1 : null),
    precipitation_probability: f(w => w.precipitation_probability),
    sunshine_duration: f(w => w.sunshine == null ? null : w.sunshine * 60)
  };
  // Tageswerte aus den Stundenwerten
  const daily = {time: days};
  const agg = (day, v, fn) => { const a = vals(times.map((t, i) => t.startsWith(day) ? hourly[v][i] : null)); return a.length >= 12 ? fn(a) : null; };
  daily.temperature_2m_max = days.map(dd => agg(dd, 'temperature_2m', a => Math.max(...a)));
  daily.temperature_2m_min = days.map(dd => agg(dd, 'temperature_2m', a => Math.min(...a)));
  daily.precipitation_sum = days.map(dd => agg(dd, 'precipitation', a => a.reduce((x, y) => x + y, 0)));
  daily.wind_gusts_10m_max = days.map(dd => agg(dd, 'wind_gusts_10m', a => Math.max(...a)));
  daily.sunshine_duration = days.map(dd => { const a = vals(rec.map((w, i) => times[i].startsWith(dd) && w ? w.sunshine : null)); return a.length >= 12 ? a.reduce((x, y) => x + y, 0) * 60 : null; });
  daily.weather_code = days.map((dd, j) => {
    const cs = vals(times.map((t, i) => t.startsWith(dd) ? hourly.weather_code[i] : null));
    if(cs.length < 12) return null;
    const sum = daily.precipitation_sum[j] ?? 0;
    if(cs.some(c => c >= 95)) return cs.includes(96) ? 96 : 95;
    if(cs.some(c => c === 71 || c === 73) && sum >= 0.5) return sum >= 5 ? 73 : 71;
    if(sum >= 10) return 65; if(sum >= 2) return 63; if(sum >= 0.5) return 61;
    const cc = mean(vals(times.map((t, i) => t.startsWith(dd) && +t.slice(11, 13) >= 8 && +t.slice(11, 13) <= 16 ? hourly.cloud_cover[i] : null)));
    return cc == null ? 3 : cc < 12 ? 0 : cc < 40 ? 1 : cc < 75 ? 2 : 3;
  });
  daily.sunrise = days.map(() => null);
  daily.sunset = days.map(() => null);
  const st = (j.sources || []).find(x => fc.has(x.id)) || j.sources?.[0];
  const nice = n => String(n || '').toLowerCase().replace(/(^|[\s\-\/(])(\p{L})/gu, (m, p1, c) => p1 + c.toUpperCase());
  return {hourly, daily, station: st ? {name: nice(st.station_name), dist: Math.round((st.distance || 0) / 1000)} : null};
}

async function fetchEns(loc, id){
  const u = new URL('https://ensemble-api.open-meteo.com/v1/ensemble');
  u.search = new URLSearchParams({latitude: loc.lat, longitude: loc.lon, hourly: 'precipitation', models: id, timezone: 'auto', forecast_days: DAYS});
  const r = await fetch(u);
  if(!r.ok) throw new Error(id + ': HTTP ' + r.status);
  return r.json();
}
/* UV-Index: Die meisten Modelle bei Open-Meteo liefern keinen. Daher CAMS (Copernicus-Atmosphärendienst,
   rechnet Ozon und Wolken ein, 5 Tage) und danach NOAA GFS (16 Tage). */
async function fetchUV(loc){
  const get = async (base, extra) => {
    const u = new URL(base);
    u.search = new URLSearchParams({latitude: loc.lat, longitude: loc.lon, timezone: 'auto', hourly: 'uv_index', ...extra});
    const r = await fetch(u); if(!r.ok) throw new Error('UV: HTTP ' + r.status);
    return (await r.json()).hourly;
  };
  const [cams, gfs] = await Promise.allSettled([
    get('https://air-quality-api.open-meteo.com/v1/air-quality', {forecast_days: 5}),
    get('https://api.open-meteo.com/v1/forecast', {models: 'ncep_gfs_seamless', forecast_days: DAYS})
  ]);
  return {cams: cams.value, gfs: gfs.value};
}
function uvSeries(u, times, days){
  if(!u) return null;
  const align = h => {
    if(!h?.time || !h.uv_index) return null;
    const idx = new Map(h.time.map((t, i) => [t, i]));
    return times.map(t => { const i = idx.get(t); return i == null ? null : h.uv_index[i]; });
  };
  const a = align(u.cams), b = align(u.gfs);
  if(!a && !b) return null;
  const h = times.map((_, i) => a?.[i] ?? b?.[i] ?? null);
  const src = times.map((_, i) => a?.[i] != null ? 'cams' : b?.[i] != null ? 'gfs' : null);
  const dmax = days.map(day => { let m = null; times.forEach((t, i) => { if(t.startsWith(day) && h[i] != null) m = Math.max(m ?? 0, h[i]); }); return m; });
  return {h, src, dmax};
}
/* UV-Stufen nach WHO */
const UVC = [[3, 'niedrig', '#3a9d23'], [6, 'mäßig', '#e0b800'], [8, 'hoch', '#f26a00'], [11, 'sehr hoch', '#d8001d'], [Infinity, 'extrem', '#6b49c8']];
const uvCat = v => { const n = Math.round(v ?? 0); const c = UVC.find(x => n < x[0]); return {n, t: c[1], c: c[2]}; };
const uvAdvice = n => n >= 8 ? 'Sehr hohe UV-Belastung: zwischen 11 und 16 Uhr möglichst im Schatten oder drinnen bleiben, Sonnenschutz unbedingt nötig.'
  : n >= 6 ? 'Hohe UV-Belastung: mittags Schatten suchen, Kleidung, Hut, Sonnenbrille und Sonnencreme.'
  : n >= 3 ? 'Mäßige UV-Belastung: zur Mittagszeit Sonnenschutz empfohlen.'
  : 'Niedrige UV-Belastung: kein besonderer Sonnenschutz nötig.';

/* Regenwahrscheinlichkeit = Anteil der Ensemble-Läufe mit Niederschlag */
function ensProb(list, times, days){
  const members = [];   // je Lauf: Array über times
  list.forEach(j => {
    const h = j.hourly; if(!h?.time) return;
    const idx = new Map(h.time.map((t, i) => [t, i]));
    Object.keys(h).filter(k => k.startsWith('precipitation')).forEach(k => {
      members.push(times.map(t => { const i = idx.get(t); return i == null ? null : h[k][i]; }));
    });
  });
  if(!members.length) return null;
  const prob = times.map((_, i) => {
    const v = members.map(m => m[i]).filter(x => x != null);
    return v.length ? v.filter(x => x >= RAIN_MM).length / v.length : null;
  });
  const dprob = days.map(day => {
    let wet = 0, n = 0;
    members.forEach(m => {
      let sum = 0, cnt = 0;
      times.forEach((t, i) => { if(t.startsWith(day) && m[i] != null){ sum += m[i]; cnt++; } });
      if(cnt >= 12){ n++; if(sum >= 0.5) wet++; }
    });
    return n ? wet / n : null;
  });
  return {prob, dprob, n: members.length};
}
function pruneCache(){
  try{
    for(let i = localStorage.length - 1; i >= 0; i--){
      const k = localStorage.key(i);
      if(k?.startsWith('wx.cache.')){ const v = JSON.parse(localStorage.getItem(k)); if(!v?.at || Date.now() - v.at > 2 * 86400e3) localStorage.removeItem(k); }
    }
  }catch{}
}

/* ================= DWD-Warnungen (über Bright Sky) ================= */
const SEV = {
  minor:    {n: 1, t: 'Wetterwarnung',           c: '#ffe14d', ink: '#2b2300'},
  moderate: {n: 2, t: 'Markantes Wetter',        c: '#ff9a1f', ink: '#2b1500'},
  severe:   {n: 3, t: 'Unwetterwarnung',         c: '#e5342b', ink: '#ffffff'},
  extreme:  {n: 4, t: 'Extremes Unwetter',       c: '#8e1a6e', ink: '#ffffff'}
};
const BERLIN_FULL = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
/* Zeitpunkt als "heute 18:00", "morgen 06:00" oder "Fr 14:00" (deutsche Zeit) */
const BERLIN = {format(dt){
  const [day, time] = BERLIN_FULL.format(dt).split(' ');
  const today = BERLIN_FULL.format(new Date()).split(' ')[0];
  const tm = dateOf(today); tm.setDate(tm.getDate() + 1);
  const dd = dateOf(day);
  const lbl = day === today ? 'heute' : dd.getTime() === tm.getTime() ? 'morgen' : WD[dd.getDay()];
  return `${lbl} ${time}`;
}};
const BERLIN_KEY = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'});
const hourKey = iso => BERLIN_KEY.format(new Date(iso)).replace(' ', 'T').slice(0, 13);
const isActive = a => !a.onset || new Date(a.onset).getTime() <= Date.now();
const isWind = a => /BÖ|STURM|ORKAN|WIND/i.test(a.event_de || '');

async function loadAlerts(loc, force = false){
  const key = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`;
  if(!force && alerts && alerts.key === key && !alerts.error && Date.now() - alerts.at < 5 * 60e3) return;
  try{
    const u = new URL('https://api.brightsky.dev/alerts');
    u.search = new URLSearchParams({lat: loc.lat, lon: loc.lon, tz: 'Europe/Berlin'});
    const r = await fetch(u);
    if(r.status === 404){ alerts = {key, at: Date.now(), list: [], loc: null}; }
    else{
      if(!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const now = Date.now();
      const list = (j.alerts || [])
        .filter(a => a.status !== 'test' && a.response_type !== 'allclear' && (!a.expires || new Date(a.expires).getTime() > now))
        .sort((a, b) => isActive(b) - isActive(a) || (SEV[b.severity]?.n || 0) - (SEV[a.severity]?.n || 0) || new Date(a.onset) - new Date(b.onset));
      alerts = {key, at: now, list, loc: j.location || null};
    }
  }catch{
    alerts = {key, at: Date.now(), list: [], loc: null, error: true};
  }
  if(key === `${curLoc().lat.toFixed(2)},${curLoc().lon.toFixed(2)}`){ renderWarn();
    // Ort liegt außerhalb Deutschlands: DWD-Pollenindex passt nicht, neu laden (dann Open-Meteo)
    if(!alerts.loc && !alerts.error && pollen?.src === 'dwd' && pollen.auto && pollen.key === key) pollen = null;
    if(data) render(data); }
}
function renderWarn(){
  const el = $('warn');
  const link = '<a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html" target="_blank" rel="noopener">beim DWD</a>';
  if(!alerts){ el.innerHTML = ''; return; }
  if(alerts.error){ el.innerHTML = `<p class="warn-none">Warnungen gerade nicht abrufbar. Aktuelle Warnungen ${link}.</p>`; return; }
  if(!alerts.loc && !alerts.list.length){ el.innerHTML = `<p class="warn-none">Amtliche DWD-Warnungen gibt es nur für Orte in Deutschland.</p>`; return; }
  const place = alerts.loc?.name_short || alerts.loc?.name || curLoc().name;
  if(!alerts.list.length){ el.innerHTML = `<p class="warn-none warn-ok"><span class="dot" style="background:#2eaf6a"></span>Keine amtlichen Warnungen für ${esc(place)}. Quelle: Deutscher Wetterdienst.</p>`; return; }
  const open = store.get('wx.openWarn', null);
  el.innerHTML = alerts.list.map(a => {
    const v = SEV[a.severity] || SEV.minor;
    const from = a.onset ? BERLIN.format(new Date(a.onset)) : '', to = a.expires ? BERLIN.format(new Date(a.expires)) : 'auf Weiteres';
    const active = !a.onset || new Date(a.onset).getTime() <= Date.now();
    return `<details class="warn-item" style="--wc:${v.c};--wi:${v.ink}" data-w="${esc(a.alert_id)}" ${open === a.alert_id ? 'open' : ''}>
      <summary>
        <span class="warn-lvl">Stufe ${v.n} · ${v.t}${active ? '' : ' · angekündigt'}</span>
        <span class="warn-ev">${esc(a.event_de || 'Warnung')}</span>
        <span class="warn-time">${active ? 'bis' : esc(from) + ' bis'} ${esc(to)} Uhr</span>
      </summary>
      <div class="warn-body">
        <p><b>${esc(a.headline_de || '')}</b></p>
        <p>${esc(a.description_de || '')}</p>
        ${a.instruction_de ? `<p class="warn-ins">${esc(a.instruction_de)}</p>` : ''}
        <p class="warn-src">Amtliche Warnung des Deutschen Wetterdienstes für ${esc(place)} · ${link}</p>
      </div>
    </details>`;
  }).join('');
}

let loadRun = null, loadAgain = false, retryT = 0;
function load(force = false){
  // läuft schon ein Abruf, nicht parallel starten, sondern danach einmal nachholen
  if(loadRun){ if(force) loadAgain = true; return loadRun; }
  loadRun = loadNow(force).finally(() => { loadRun = null; if(loadAgain){ loadAgain = false; load(true); } });
  return loadRun;
}
let lastLoad = 0, loadInfo = null, loadSeq = 0;
/* Teilausfälle: Nach dem Aufwachen ist das Netz oft noch nicht bereit, dann fehlen einzelne Modelle.
   Nur die fehlenden Abrufe werden wiederholt, mit wachsendem Abstand und höchstens viermal. */
const REFILL_S = [2, 8, 30, 120], PARTIAL_MIN = 2, KEEP_FULL_H = 3;
// dauerhaft: Anfrage abgelehnt (z. B. Ort außerhalb des Modellgebiets) oder keine Station; 408 und 429 sind vorübergehend
const permanent = e => /HTTP 4(?!08|29)\d\d|keine Station/.test(e?.message || '');
const missing = jobs => jobs.filter(j => !j.data && !permanent(j.err));
const cacheKey = loc => `wx.cache.${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}`;
const runJobs = jobs => Promise.all(jobs.map(j => j.run().then(d => { j.data = d; j.err = null; }, e => { j.err = e; })));
function showJobs(jobs, key, sig){
  const mj = jobs.filter(j => j.kind === 'model');
  const ok = mj.filter(j => j.data?.hourly?.time || j.data?.weather).map(j => ({m: j.m, d: j.data}));
  if(!ok.some(o => o.d.hourly?.time)) throw new Error('Keine Daten');
  const failed = mj.filter(j => j.err).map(j => j.m.name), partial = missing(jobs).length > 0;
  // Ein vollständigerer, noch junger Stand ist besser als eine Vorhersage aus wenigen Modellen
  const old = store.get(key, null);
  if(partial && old?.sig === sig && old.models?.length > ok.length && Date.now() - old.at < KEEP_FULL_H * 3600e3){
    loadInfo = {at: Date.now(), ok: false, msg: `nur ${ok.length} von ${mj.length} Modellen`};
    setStamp(stampText(old) + ' · nicht erreichbar: ' + failed.join(', ') + ', zeige letzten Stand', true);
    return;
  }
  const merged = merge(ok);
  merged.at = Date.now();
  merged.sig = sig;
  merged.failed = failed;
  merged.partial = partial;
  const ens = jobs.filter(j => j.kind === 'ens' && j.data);
  merged.ens = ensProb(ens.map(j => j.data), merged.times, merged.days);
  if(merged.ens) merged.ens.src = ens.map(j => j.id);
  merged.uv = uvSeries(jobs.find(j => j.kind === 'uv').data, merged.times, merged.days);
  pruneCache();
  store.set(key, merged);
  lastLoad = Date.now();
  loadInfo = {at: Date.now(), ok: true, msg: `${ok.length} Modelle`};
  render(merged);
}
async function refill(jobs, key, sig, seq){
  for(const s of REFILL_S){
    if(!missing(jobs).length) return;
    await new Promise(r => setTimeout(r, s * 1000));
    // neuer Abruf gestartet oder Ort gewechselt → aufhören
    const stop = () => seq !== loadSeq || !curLoc() || cacheKey(curLoc()) !== key;
    if(stop()) return;
    const todo = missing(jobs);
    await runJobs(todo);
    if(stop()) return;
    if(todo.some(j => j.data)) try{ showJobs(jobs, key, sig); }catch(e){ console.error(e); }
  }
}
async function loadNow(force = false){
  if(cur === -1 && (force || !gpsLoc || Date.now() - (gpsLoc.at || 0) > GPS_MIN * 60e3)){
    if(gpsLoc){
      // bekannten Standort sofort zeigen, GPS im Hintergrund prüfen; nur bei echtem Ortswechsel neu laden
      const old = gpsLoc;
      withTimeout(locate(), 10000).then(g => { if(cur === -1 && (g.lat !== old.lat || g.lon !== old.lon)) setTimeout(() => load(), 0); }).catch(() => {});
    }else{
      try{ await withTimeout(locate(), 10000); }
      catch{ cur = 0; store.set('wx.cur', 0); setStamp('Standort nicht freigegeben, zeige ' + favs[0].name, true); }
    }
  }
  const loc = curLoc();
  $('locName').textContent = loc.name;
  $('locGps').toggleAttribute('hidden', cur !== -1);
  if(!alerts || alerts.key !== `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`){ alerts = null; renderWarn(); }
  loadAlerts(loc, force);
  const key = cacheKey(loc);
  const cached = store.get(key, null);
  const models = activeModels();
  const sig = 'd' + DAYS + ':' + HOURLY.split(',').length + '/' + DAILY.split(',').length + ':' + [...models.map(m => m.id)].sort().join(',');
  if(cached && cached.sig === sig){
    let ok = !!(cached.H && cached.D) && HOURLY.split(',').every(v => cached.H[v]) && DAILY.split(',').every(v => cached.D[v]);
    try{ render(cached); }catch(e){ console.error(e); ok = false; store.set(key, null); }
    if(ok && !force && Date.now() - cached.at < (cached.partial ? PARTIAL_MIN : STALE_MIN) * 60e3) return;   // unvollständig → immer neu abrufen
  }
  $('refreshBtn').classList.add('spin');
  loadInfo = {at: Date.now(), ok: null, msg: 'läuft'};
  try{
    const jobs = [
      ...models.map(m => ({kind: 'model', m, run: () => m.src === 'mosmix' ? fetchMosmix(loc) : fetchModel(loc, m.id)})),
      ...ENS_MODELS.map(id => ({kind: 'ens', id, run: () => fetchEns(loc, id)})),
      {kind: 'uv', run: async () => { const u = await fetchUV(loc); if(!u.cams && !u.gfs) throw new Error('UV: keine Daten'); return u; }}
    ];
    const seq = ++loadSeq;
    await runJobs(jobs);
    showJobs(jobs, key, sig);
    refill(jobs, key, sig, seq);   // fehlende Teile im Hintergrund nachholen
  }catch(e){
    loadInfo = {at: Date.now(), ok: false, msg: e?.name === 'AbortError' ? 'Zeitüberschreitung' : (e?.message || String(e))};
    if(!cached) showError('Vorhersage konnte nicht geladen werden (' + loadInfo.msg + '). Bitte Internetverbindung prüfen.');
    else setStamp(stampText(cached) + ' · nicht aktualisiert (' + loadInfo.msg + '), zeige letzten Stand', true);
    // nach dem Aufwachen ist das Netz oft noch nicht bereit: in 5 Sekunden noch einmal versuchen
    clearTimeout(retryT); retryT = setTimeout(() => load(), 5000);
  }finally{
    $('refreshBtn').classList.remove('spin');
  }
}

/* Mehrere Modell-Antworten zu einer Zeitachse zusammenführen */
function merge(ok){
  const om = ok.filter(o => o.d.hourly?.time);
  const base = om.reduce((a, b) => b.d.hourly.time.length > a.d.hourly.time.length ? b : a);
  const times = base.d.hourly.time;
  const days = base.d.daily.time;
  const off = base.d.utc_offset_seconds || 0;
  let mos = null;
  ok.forEach(o => { if(o.m.src === 'mosmix'){ o.d = mosmixToOM(o.d, off, times, days); mos = {prob: o.d.hourly.precipitation_probability.map(v => v == null ? null : v / 100), station: o.d.station}; } });
  const pick = (d, block, varName, t, arr) => {
    const src = d[block];
    if(!src || !src[varName]) return arr.map(() => null);
    const idx = new Map(src.time.map((x, i) => [x, i]));
    return arr.map(x => { const i = idx.get(x); return i == null ? null : src[varName][i]; });
  };
  const H = {}, D = {};
  HOURLY.split(',').forEach(v => H[v] = ok.map(o => pick(o.d, 'hourly', v, null, times)));
  DAILY.split(',').forEach(v => D[v] = ok.map(o => pick(o.d, 'daily', v, null, days)));
  return {
    models: ok.map(o => o.m.id),
    off, times, days, H, D, mos,
    elevation: base.d.elevation
  };
}

/* Nur die angetippten Modelle anzeigen */
function viewOf(d){
  const all = [...d.models].sort((a, b) => modelRank(a) - modelRank(b));   // gewählte Reihenfolge
  let ids = sel ? all.filter(id => sel.includes(id)) : all;
  const filtered = ids.length > 0 && ids.length !== d.models.length;
  if(!filtered) ids = all;
  const ix = ids.map(id => d.models.indexOf(id));
  const sub = B => Object.fromEntries(Object.entries(B).map(([k, arr]) => [k, ix.map(i => arr[i])]));
  return {...d, models: ids, H: sub(d.H), D: sub(d.D), filtered};
}
/* Niederschlagsrisiko einer Stunde: Ensemble, wenn alle Modelle angezeigt werden, sonst Anteil der gewählten Modelle */
const useEns = d => d.ens && !d.filtered;
const onlyMos = d => d.mos && d.models.length === 1 && d.models[0] === 'dwd_mosmix';
const rainP = (d, i, s) => useEns(d) && d.ens.prob[i] != null ? d.ens.prob[i]
  : onlyMos(d) && d.mos.prob[i] != null ? d.mos.prob[i] : s.agree;

/* Zusammenfassung pro Stunde über alle Modelle */
function hourStats(d, i){
  const lead = i - (d._i0 ?? 0);
  const W = d.models.map(id => weight(id, lead));
  const col = v => d.H[v] ? d.H[v].map(a => a[i]) : d.models.map(() => null);   // ältere Zwischenspeicher haben nicht jede Größe
  const T = col('temperature_2m');
  const present = T.map(v => v != null);
  // nur Modelle, die für diese Stunde überhaupt Daten liefern
  const pc = v => col(v).map((x, k) => present[k] ? x : null);
  const only = v => vals(pc(v));
  const wm = v => wmean(pc(v), W);
  const t = vals(T), P = pc('precipitation'), p = vals(P);
  let wet = 0, wsum = 0;
  P.forEach((v, k) => { if(v != null){ wsum += W[k]; if(v >= RAIN_MM) wet += W[k]; } });
  const isDay = only('is_day');
  return {
    n: t.length,
    t: wmean(T, W), tmin: t.length ? Math.min(...t) : null, tmax: t.length ? Math.max(...t) : null,
    per: T,
    feel: wm('apparent_temperature'),
    p: wmean(P, W), pmax: p.length ? Math.max(...p) : null,
    agree: wsum ? wet / wsum : 0,
    wetN: p.filter(v => v >= RAIN_MM).length, pN: p.length,
    snow: wm('snowfall'),
    code: wmode(pc('weather_code'), W),
    cloud: wm('cloud_cover'),
    wind: wm('wind_speed_10m'),
    gust: median(only('wind_gusts_10m')),
    dir: circMean(only('wind_direction_10m')),
    rh: wm('relative_humidity_2m'),
    sun: wm('sunshine_duration'),
    day: isDay.length ? mean(isDay) >= .5 : true
  };
}
function dayStats(d, j){
  const lead = (j - (d._t0 ?? 0)) * 24 + 12;
  const W = d.models.map(id => weight(id, lead));
  const col = v => d.D[v] ? d.D[v].map(a => a[j]) : d.models.map(() => null);
  const mx = col('temperature_2m_max'), mn = col('temperature_2m_min'), P = col('precipitation_sum');
  const vmx = vals(mx), vmn = vals(mn), p = vals(P);
  return {
    n: vmx.length,
    max: wmean(mx, W), min: wmean(mn, W),
    maxLo: vmx.length ? Math.min(...vmx) : null, maxHi: vmx.length ? Math.max(...vmx) : null,
    minLo: vmn.length ? Math.min(...vmn) : null, minHi: vmn.length ? Math.max(...vmn) : null,
    p: wmean(P, W), wetN: p.filter(v => v >= 0.3).length, pN: p.length,
    code: wmode(col('weather_code'), W),
    gust: median(vals(col('wind_gusts_10m_max'))),
    sun: wmean(col('sunshine_duration'), W),
    sunrise: col('sunrise').find(Boolean), sunset: col('sunset').find(Boolean),
    perMax: mx, perMin: mn, perP: P, perCode: col('weather_code')
  };
}

/* ================= Zeit-Helfer ================= */
const localNowKey = off => new Date(Date.now() + off * 1000).toISOString().slice(0, 13);
const hh = t => t.slice(11, 13);
const WD = ['So','Mo','Di','Mi','Do','Fr','Sa'];
const dateOf = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
function dayName(s, todayStr){
  if(s === todayStr) return 'Heute';
  const t = dateOf(todayStr); t.setDate(t.getDate() + 1);
  const dd = dateOf(s);
  if(dd.getTime() === t.getTime()) return 'Morgen';
  return WD[dd.getDay()];
}
const dayShort = s => { const d = dateOf(s); return `${d.getDate()}.${d.getMonth() + 1}.`; };
const compass = deg => deg == null ? '' : ['N','NO','O','SO','S','SW','W','NW'][Math.round(deg / 45) % 8];

// Stand: normal nur unter „Mehr“; im Kopf nur, wenn etwas nicht stimmt (Fehler, Teilansicht)
function setStamp(t, warn){ $('stamp').textContent = warn ? t : ''; $('stamp').hidden = !warn; $('stampMore').textContent = t; }
function stampText(d){
  const t = new Date(d.at);
  return `Stand ${t.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'})} · ${d.models.length} ${d.models.length === 1 ? 'Modell' : 'Modelle'}`;
}
function showError(msg){
  $('nowCond').textContent = msg;
  $('summary').textContent = '';
}

/* ================= Rendern ================= */
function render(raw){
  data = raw;
  const d = viewOf(raw);
  const loc = curLoc();
  $('locName').textContent = loc.name;
  $('locGps').toggleAttribute('hidden', cur !== -1);
  renderChips(raw);
  const nowKey = localNowKey(d.off);
  let i0 = d.times.findIndex(t => t.slice(0, 13) === nowKey);
  if(i0 < 0) i0 = 0;
  const todayStr = d.times[i0].slice(0, 10);
  const todayIdx = Math.max(0, d.days.indexOf(todayStr));
  d._i0 = i0; d._t0 = todayIdx;
  const nowS = hourStats(d, i0);
  const today = dayStats(d, todayIdx);

  // Hero
  const c = cond(nowS.code);
  $('nowIcon').innerHTML = iconSVG(nowS.code, nowS.day);
  $('nowTemp').textContent = r0(nowS.t) + '°';
  $('nowCond').textContent = c.t;
  // Kopf knapp: Tiefst/Höchst stehen in der Tagesliste, UV in seiner Kachel
  $('nowMeta').textContent = `Gefühlt ${r0(nowS.feel)}° · Wind ${r0(nowS.wind)} km/h ${compass(nowS.dir)}`;
  $('hero').className = 'hero ' + skyClass(c.k, nowS.day);
  document.documentElement.dataset.sky = skyClass(c.k, nowS.day).slice(4);   // Himmel für das Design „Atmosphäre“
  document.querySelector('meta[name=theme-color]').content = design === 'edel' ? '#141822' : design === 'clean' ? '#ffffff' : design === 'atmo' ? (getComputedStyle(document.documentElement).getPropertyValue('--sky1').trim() || '#2f4a6a') : nowS.day ? '#2a6fb8' : '#0b1430';
  $('summary').textContent = summary(d, i0);
  renderFan(d, i0);
  renderSources(d, i0);
  $('meanLabel').textContent = weighted ? 'gewichtetes Mittel der Modelle (Regionalmodelle zählen in den ersten 48 Stunden doppelt, danach ECMWF)' : 'Mittel aller Modelle';
  let st = stampText(raw);
  let note = '';
  if(d.filtered) note += ` · Ansicht: ${d.models.map(id => MODELS.find(m => m.id === id).name).join(', ')}`;
  if(d.failed?.length) note += ` · nicht erreichbar: ${d.failed.join(', ')}`;
  setStamp(st + note, !!note);

  renderLegend(d);
  drawHours(d, i0);
  drawRain(d, i0);
  drawWind(d, i0);
  drawUV(d, i0);
  drawCloud(d, i0);
  window.syncHours?.();
  if(dayView === 'strip'){ renderStrip(d, todayStr); renderRS(d, todayStr); window.syncDays?.(); } else renderDays(d, todayStr, nowS.t);
  renderAgree(d, todayStr);
  mapSetLoc(loc);
  loadPollen();
  if(view === 'hist') loadHist();
  wxView = {d, i0, todayStr};
  recordForecast(raw);
  renderExtras(); loadExtra();
  renderVerify(); loadCompare();
}

/* Kurzfazit in einem Satz */
function summary(d, i0){
  const N = Math.min(12, d.times.length - i0);
  const hs = [];
  for(let k = 0; k < N; k++){ const s = hourStats(d, i0 + k); hs.push({t: d.times[i0 + k], s, p: rainP(d, i0 + k, s)}); }
  const parts = [];
  const act = (alerts?.list || []).filter(a => !a.onset || new Date(a.onset).getTime() <= Date.now() + 12 * 3600e3);
  if(act.length){
    const a = act[0];
    parts.push(`DWD-Warnung: ${a.event_de}${a.expires ? ' bis ' + BERLIN.format(new Date(a.expires)) + ' Uhr' : ''}.`);
  }
  const nowWet = hs[0].p >= .5;
  if(nowWet){
    const dry = hs.find(h => h.p < .34);
    const isSnow = hs[0].s.snow > 0.05;
    parts.push(dry ? `${isSnow ? 'Schnee' : 'Niederschlag'} lässt gegen ${+hh(dry.t)} Uhr nach.` : `${isSnow ? 'Schneefall' : 'Niederschlag'} hält die nächsten ${N} Stunden an.`);
  }else{
    const wet = hs.find(h => h.p >= .5);
    if(wet){
      const s = wet.s, kind = s.snow > 0.05 ? 'Schnee' : 'Regen';
      const why = useEns(d) ? `Wahrscheinlichkeit ${Math.round(wet.p * 100)} %` : `${s.wetN} von ${s.pN} Modellen`;
      parts.push(`Ab etwa ${+hh(wet.t)} Uhr ${kind} wahrscheinlich (${why}).`);
    }else{
      const maybe = hs.find(h => h.p >= .1);
      parts.push(maybe ? `Weitgehend trocken, ab ${+hh(maybe.t)} Uhr geringes Niederschlagsrisiko (${Math.round(Math.max(...hs.map(h => h.p)) * 100)} %).` : `Die nächsten ${N} Stunden trocken.`);
    }
  }

  const gmax = Math.max(...hs.map(h => h.s.gust ?? 0));
  if(gmax >= 75) parts.push(`Sturmböen bis ${Math.round(gmax)} km/h möglich.`);
  else if(gmax >= 50) parts.push(`Windböen bis ${Math.round(gmax)} km/h.`);
  const ts = hs.map(h => h.s.t).filter(v => v != null);
  const frost = ts.some(v => v <= 0);
  if(frost && ts.some(v => v > 0)) parts.push('Temperatur um den Gefrierpunkt, Glätte möglich.');
  else if(frost && ts.every(v => v <= 0)) parts.push('Durchgehend Frost.');
  return parts.join(' ');
}

function renderLegend(d){
  const on = $('showModels').checked;
  const el = $('legend');
  el.hidden = !on;
  el.innerHTML = d.models.map(id => { const m = MODELS.find(x => x.id === id); return `<span><i style="background:${m.c}"></i>${esc(m.name)}</span>`; }).join('');
}

/* ----- Tagesleiste über den 48-Stunden-Grafiken -----
   Liegt im Bereich y < 0 der Grafik (viewBox beginnt bei -DAYROW), damit alle übrigen Koordinaten bleiben.
   Die Beschriftung des Tages am linken Rand bleibt beim Wischen stehen. */
const DAYROW = 30;
function setDayRow(svg, o, d, i0, N, x, step){
  const vb = svg.getAttribute('viewBox').split(' ').map(Number), W = vb[2], H = vb[3];
  if(svg.closest('.pane-add') || svg.id === 'hourChart'){   // zugeschaltete Grafik: Tage stehen schon über der Temperatur, Mitternacht als Linie
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px'; svg.innerHTML = o; svg._days = null; return;
  }
  const today = d.times[d._i0 ?? i0].slice(0, 10);
  const segs = []; let a = 0;
  for(let k = 1; k <= N; k++) if(k === N || hh(d.times[i0 + k]) === '00'){ segs.push([a, k - 1]); a = k; }
  let row = '';
  const info = segs.map(([a, b], n) => {
    const ds = d.times[i0 + a].slice(0, 10), dn = dayName(ds, today);
    const long = `${dn === 'Heute' || dn === 'Morgen' ? dn + ', ' + WD[dateOf(ds).getDay()] : dn} ${dayShort(ds)}`;
    const x0 = Math.max(0, x(a) - step / 2) + 2, x1 = Math.min(W, x(b) + step / 2) - 2;
    const wl = long.length * 7.4 + 8, ws = dn.length * 7.6 + 8;   // geschätzte Textbreite
    const label = x1 - x0 - 16 >= wl ? long : x1 - x0 - 12 >= ws ? dn : '';
    row += `<rect x="${x0}" y="${-DAYROW + 3}" width="${x1 - x0}" height="22" rx="11" fill="${dn === 'Heute' ? 'color-mix(in srgb,var(--rain) 16%,transparent)' : 'var(--soft)'}"/>`;
    if(label) row += `<text class="dlab" x="${x0 + 10}" y="${-DAYROW + 18.5}" font-size="12.5" font-weight="800" fill="currentColor">${label}</text>`;
    return label ? {x0, x1, w: label === long ? wl : ws} : null;
  });
  svg.setAttribute('viewBox', `0 ${-DAYROW} ${W} ${H + DAYROW}`);
  svg.style.height = (H + DAYROW) + 'px';
  svg.innerHTML = row + o;
  const labs = svg.querySelectorAll('text.dlab');
  svg._days = info.filter(Boolean).map((v, n) => ({...v, el: labs[n]}));
  stickDays(svg);
}
// Tagesbeschriftung am linken Rand festhalten (nur Attribut schreiben, kein Layout lesen außer scrollLeft)
function stickDays(svg){
  const wrap = svg.parentElement; if(!svg._days || !wrap) return;
  const sl = wrap.scrollLeft - (svg._padL ??= parseFloat(getComputedStyle(wrap).paddingLeft) || 0);
  for(const g of svg._days){
    const xx = Math.min(Math.max(g.x0 + 10, sl + 10), g.x1 - g.w - 2);
    if(g.last !== xx){ g.el.setAttribute('x', xx); g.last = xx; }
  }
}
document.addEventListener('scroll', e => { const svg = e.target.firstElementChild; if(svg?._days) stickDays(svg); }, {capture: true, passive: true});

/* ----- Quellenzeile unter jeder Grafik: nennt nur Modelle, die für diesen Wert wirklich Daten geliefert haben ----- */
const ENS_NAME = {dwd_icon_seamless_eps: 'DWD ICON-EPS', ecmwf_ifs025_ensemble: 'ECMWF-Ensemble'};
function srcModels(d, v, i0, n){
  return d.models.filter((_, mi) => { const a = d.H[v]?.[mi]; if(!a) return false; for(let k = i0; k < Math.min(a.length, i0 + n); k++) if(a[k] != null) return true; return false; })
    .map(id => MODELS.find(m => m.id === id)?.name || id);
}
function renderSources(d, i0){
  // kurz halten: welche Modelle genau, steht im Infoblatt („Gerade geladen“)
  const L = (v, n = 48) => { const m = srcModels(d, v, i0, n).length; return m === 1 ? '1 Modell' : m + ' Modellen'; };
  const ens = useEns(d) ? `${d.ens.n} Ensemble-Läufen (${(d.ens.src || ENS_MODELS).map(id => ENS_NAME[id] || id).join(', ')})` : 'den gewählten Modellen';
  const mos = d.mos && d.models.includes('dwd_mosmix');
  const T = {
    temp: `Mittel aus ${L('temperature_2m')}`,
    rain: `Menge aus ${L('precipitation')}, Wahrscheinlichkeit aus ${ens}${mos ? ', grün: DWD MOSMIX' : ''}`,
    cloud: `Bewölkung und Sonne aus ${L('cloud_cover')}`,
    wind: `Mittel aus ${L('wind_speed_10m')}${(alerts?.list || []).some(isWind) ? ', Warnband: DWD' : ''}`,
    uv: 'CAMS (5 Tage), danach NOAA GFS',
    days: `Mittel aus ${L('temperature_2m', d.times.length)}, Regenwahrscheinlichkeit aus ${ens}`
  };
  document.querySelectorAll('p.src[data-src]').forEach(p => { const t = T[p.dataset.src]; if(t != null) p.innerHTML = `<span class="src-t"><b>Quelle:</b> ${t}</span><span class="src-more">Details</span>`; p.title = 'Quelle: ' + t; });
}
document.addEventListener('click', e => { if(e.target.closest('p.src[data-src]')) openInfo(); });
// Überschrift einer zugeschalteten Grafik antippen: Erklärtext ein- und ausblenden
document.addEventListener('click', e => { const h = e.target.closest('.pane-add > .pane-h'); if(h) h.parentElement.classList.toggle('show-hint'); });
// ⓘ in der Kartenüberschrift: Erklärungen und Quellenzeilen der Karte ein-/ausblenden
document.addEventListener('click', e => { const b = e.target.closest('.card-head .info-i'); if(!b) return;
  const on = b.closest('.card').classList.toggle('show-info'); b.setAttribute('aria-expanded', on); });

/* ----- Modellfächer im Kopf (Design „Atmosphäre“): alle Modellkurven der nächsten 24 Stunden ----- */
function renderFan(d, i0){
  const svg = $('nowFan'), note = $('fanNote');
  if(design !== 'atmo'){ svg.innerHTML = ''; note.textContent = ''; return; }
  const N = Math.min(25, d.times.length - i0);
  const S = []; for(let k = 0; k < N; k++) S.push(hourStats(d, i0 + k));
  const per = d.models.map((_, m) => S.map(s => s.per[m] ?? null));
  const all = per.flat().filter(v => v != null);
  if(!all.length){ svg.innerHTML = ''; note.textContent = ''; return; }
  const W = 240, H = 150, lo = Math.min(...all) - 1, hi = Math.max(...all) + 1;
  const x = k => k / (N - 1) * W, y = v => H - 12 - (v - lo) / (hi - lo) * (H - 24);
  const line = a => { let p = '', pen = false; a.forEach((v, k) => { if(v == null){ pen = false; return; } p += (pen ? 'L' : 'M') + x(k).toFixed(1) + ',' + y(v).toFixed(1); pen = true; }); return p; };
  const mx = S.map(s => s.tmax), mn = S.map(s => s.tmin);
  let o = `<defs><linearGradient id="fanG" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity="0"/><stop offset=".3" stop-color="currentColor" stop-opacity=".2"/><stop offset="1" stop-color="currentColor" stop-opacity=".3"/></linearGradient></defs>`;
  if(mx.every(v => v != null)) o += `<path d="${line(mx)}L${mn.map((v, k) => x(k).toFixed(1) + ',' + y(v).toFixed(1)).reverse().join('L')}Z" fill="url(#fanG)"/>`;
  per.forEach(a => { o += `<path d="${line(a)}" fill="none" stroke="currentColor" stroke-opacity=".38" stroke-width="1" vector-effect="non-scaling-stroke"/>`; });
  o += `<path d="${line(S.map(s => s.t))}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  svg.innerHTML = o;
  // Satz zur Einigkeit: nächster Morgen (6 Uhr) oder Nachmittag (15 Uhr), mindestens 6 Stunden voraus
  let k = -1; for(let j = 6; j < N; j++){ const h = hh(d.times[i0 + j]); if(h === '06' || h === '15'){ k = j; break; } }
  if(k < 0){ note.textContent = ''; return; }
  const vs = per.map(a => a[k]).filter(v => v != null), same = d.times[i0 + k].slice(0, 10) === d.times[i0].slice(0, 10);
  const when = (same ? 'heute ' : 'morgen ') + (hh(d.times[i0 + k]) === '06' ? 'früh' : 'Nachmittag');
  const a = Math.min(...vs), b = Math.max(...vs);
  note.textContent = b - a < 1.5 ? `Die ${vs.length} Modelle sind sich einig: ${when} ${r0(S[k].t)} Grad.`
    : `Die ${vs.length} Modelle liegen ${when} zwischen ${r0(a)} und ${r0(b)} Grad.`;
}

/* ----- 48-Stunden-Diagramm ----- */
function drawHours(d, i0){
  const svg = $('hourChart');
  const N = Math.min(48, d.times.length - i0);
  const S = [];
  for(let k = 0; k < N; k++){ const s = hourStats(d, i0 + k); S.push({...s, pr: rainP(d, i0 + k, s)}); }
  const rainRow = !addons.includes('rain');   // sonst steht der Niederschlag ausführlich direkt darunter
  const dry = S.every(s => (s.p ?? 0) < RAIN_MM && (s.pr ?? 0) < .1);   // trocken: nur eine Textzeile statt leerer Balkenreihe
  const step = 46, padL = 26, padR = 26, H = rainRow ? (dry ? 262 : 320) : 240;
  const W = padL + padR + step * (N - 1);
  $('tempRainHint').hidden = !rainRow;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yLbl = -8, yTop = 62, yBot = 172, ySun = 202;   // Uhrzeiten stehen in der haftenden Leiste darüber (#hoursAxis)
  let lo = Math.min(...S.map(s => s.tmin ?? Infinity)), hi = Math.max(...S.map(s => s.tmax ?? -Infinity));
  if(!isFinite(lo)){ lo = 0; hi = 10; }
  if(hi - lo < 6){ const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
  const yT = v => yBot - (v - lo) / (hi - lo) * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  const showModels = $('showModels').checked;

  // Farbverlauf der Kurve nach Temperatur
  let grad = '';
  for(let g = 0; g <= 6; g++){ const t = hi - (hi - lo) * g / 6; grad += `<stop offset="${(g / 6).toFixed(3)}" stop-color="${tCol(t)}"/>`; }
  let o = DEFS + `<defs><linearGradient id="tGrad" gradientUnits="userSpaceOnUse" x1="0" y1="${yT(hi)}" x2="0" y2="${yT(lo)}">${grad}</linearGradient></defs>`;
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="${yLbl + 8}" width="${step}" height="${H - yLbl - 8}" fill="var(--night)"/>`; });
  // Uhrzeiten oben, um Mitternacht der Wochentag
  let oa = '';
  S.forEach((s, k) => {
    const t = d.times[i0 + k], mid = hh(t) === '00';
    if(mid) o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${H}" stroke="${line}" stroke-width="1.5"/>`;
    oa += `<text x="${x(k)}" y="18" text-anchor="middle" font-size="13" font-weight="${k === 0 || mid ? 800 : 600}" fill="${k === 0 || mid ? 'currentColor' : mute}">${k === 0 ? 'Jetzt' : hh(t)}</text>`;
  });
  const ax = $('hoursAxis'); ax.setAttribute('width', W); ax.setAttribute('viewBox', `0 0 ${W} 26`);
  setDayRow(ax, oa, d, i0, N, x, step);
  // Spanne der Modelle, dezent
  const band = S.map((s, k) => s.tmax == null ? null : [x(k), yT(s.tmax), yT(s.tmin)]).filter(Boolean);
  if(band.length) o += `<path d="M${band.map(b => `${b[0]},${b[1]}`).join(' L')} L${band.slice().reverse().map(b => `${b[0]},${b[2]}`).join(' L')}Z" fill="currentColor" opacity=".07"/>`;
  if(showModels){
    d.models.forEach((id, mi) => {
      const m = MODELS.find(z => z.id === id);
      let path = '', pen = false;
      S.forEach((s, k) => { const v = s.per[mi]; if(v != null){ path += (pen ? ' L' : ' M') + `${x(k)},${yT(v)}`; pen = true; } else pen = false; });
      if(path) o += `<path d="${path}" fill="none" stroke="${m.c}" stroke-width="1.5" opacity=".85"/>`;
    });
  }
  // weiche Kurve (Catmull-Rom als Bézier)
  const P = S.map((s, k) => s.t == null ? null : [x(k), yT(s.t)]);
  let path = '';
  for(let k = 0; k < P.length; k++){
    if(!P[k]) continue;
    if(!P[k - 1]){ path += ` M${P[k][0]},${P[k][1]}`; continue; }
    const p0 = P[k - 2] || P[k - 1], p1 = P[k - 1], p2 = P[k], p3 = P[k + 1] || P[k];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    path += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1].toFixed(1)}`;
  }
  o += `<path d="${path}" fill="none" stroke="url(#tGrad)" stroke-width="5" stroke-linecap="round"/>`;
  // je Stunde: Symbol über der Kurve, Wert auf der Kurve
  S.forEach((s, k) => {
    if(s.t == null) return;
    const y = yT(s.t);
    o += `<g transform="translate(${x(k) - 16} ${y - 54}) scale(.29)">${iconSVG(s.code, s.day).replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(DEFS, '')}</g>`;
    o += `<text x="${x(k)}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor" stroke="var(--card)" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${r0(s.t)}</text>`;
  });
  // Sonnenauf- und -untergang
  const t0 = Date.parse(d.times[i0]);
  const sunAt = [];
  d.days.forEach((_, j) => {
    ['sunrise', 'sunset'].forEach(kind => {
      const v = d.D[kind]?.map(a => a[j]).find(Boolean);
      if(v){ const f = (Date.parse(v) - t0) / 3600e3; if(f >= 0 && f <= N - 1) sunAt.push({f, up: kind === 'sunrise', t: v.slice(11, 16)}); }
    });
  });
  sunAt.forEach(({f, up, t}) => {
    const cx = padL + f * step;
    o += `<line x1="${cx}" y1="${yBot + 8}" x2="${cx}" y2="${ySun - 16}" stroke="#ffb21e" stroke-width="1.5" stroke-dasharray="2 3"/>`;
    o += `<g transform="translate(${cx} ${ySun})"><path d="M-9 4 a9 9 0 0 1 18 0z" fill="#ffc22e"/><line x1="-13" y1="4.5" x2="13" y2="4.5" stroke="#ffb21e" stroke-width="2" stroke-linecap="round"/><path d="${up ? 'M0 -14 l-4 5 h8z' : 'M0 -6 l-4 -5 h8z'}" fill="#ffb21e"/></g>`;
    o += `<text x="${cx}" y="${ySun + 24}" text-anchor="middle" font-size="12" font-weight="700" fill="${mute}">${t}</text>`;
  });
  // Niederschlag unten: Balken = Menge je Stunde (Mittel), Zahl darunter = Wahrscheinlichkeit
  const yRT = 262, yRB = 296, yPr = 313;
  const pMax = Math.max(2, ...S.map(s => s.p ?? 0));
  if(rainRow && dry) o += `<text x="4" y="${H - 10}" font-size="12" font-weight="700" fill="${mute}">Niederschlag: trocken in den nächsten ${N} Stunden</text>`;
  if(rainRow && !dry){
  o += `<line x1="0" y1="${yRB}" x2="${W}" y2="${yRB}" stroke="${line}"/>`;
  o += `<text x="4" y="${yRT - 20}" font-size="11" font-weight="700" fill="${mute}">Niederschlag mm/h · Wahrscheinlichkeit</text>`;
  S.forEach((s, k) => {
    const wet = s.p != null && s.p >= RAIN_MM;
    if(wet){
      const col = s.snow > 0.05 ? 'var(--snow)' : 'var(--rain)';
      const h = Math.max(3, Math.min(s.p, pMax) / pMax * (yRB - yRT));
      o += `<rect x="${x(k) - 5}" y="${yRB - h}" width="10" height="${h}" rx="2" fill="${col}"/>`;
      if(s.p >= 0.2) o += `<text x="${x(k)}" y="${yRB - h - 4}" text-anchor="middle" font-size="11" font-weight="800" fill="${col}">${fmt1(s.p)}</text>`;
    }
    if(s.pr != null && s.pr >= .1) o += `<text x="${x(k)}" y="${yPr}" text-anchor="middle" font-size="11" font-weight="${s.pr >= .5 ? 800 : 600}" fill="${s.pr >= .5 ? 'var(--rain)' : mute}">${Math.round(s.pr * 100)} %</text>`;
  });
  }
  setDayRow(svg, o, d, i0, N, x, step);
  svg._pbase = i0;   // Stundenlinie über alle 48-Stunden-Grafiken
  setProbe(svg, S.map((_, k) => x(k)), k => { const s = S[k];
    return {t: tWhen(d.times[i0 + k]), rows: [['Temperatur', r0(s.t) + '°', tCol(s.t)], ['Spanne Temp.', s.tmin != null ? `${r0(s.tmin)}° bis ${r0(s.tmax)}°` : '–'], ['Gefühlt', r0(s.feel) + '°'], ['Wetter', cond(s.code).t],
      ['Regen', `${s.pr != null ? Math.round(s.pr * 100) + ' %' : '–'}${(s.p ?? 0) >= .05 ? ' · ' + fmt1(s.p) + ' mm' : ''}`, 'var(--rain)'], ['Wind / Böen', s.wind != null ? `${r0(s.wind)} / ${r0(s.gust)} km/h` : '–']]}; });
}

/* ----- Niederschlags-Diagramm ----- */
function drawRain(d, i0){
  const svg = $('rainChart');
  const N = Math.min(48, d.times.length - i0);
  const S = [];
  for(let k = 0; k < N; k++){ const s = hourStats(d, i0 + k); S.push({...s, pr: rainP(d, i0 + k, s)}); }
  const step = 46, padL = 26, padR = 26;   // wie die Temperatur: Stunden stehen untereinander
  const W = padL + padR + step * (N - 1), H = 138;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yTop = 26, yBot = 128, yTime = 150;   // ein Feld: Balken = Menge, Linie = Wahrscheinlichkeit
  const yPr = v => yBot - v * (yBot - yTop);
  // Mengenskala links: runde Obergrenze, damit 0 / Mitte / oben glatte Werte sind
  const rawMax = Math.max(...S.map(s => s.pmax ?? 0));
  const pMax = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 40, 50].find(v => v >= rawMax) ?? Math.ceil(rawMax / 10) * 10;
  const yMm = v => yBot - Math.min(v, pMax) / pMax * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00'){
    o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
  }
  [0, .5, 1].forEach(v => {
    o += `<line x1="${padL - step/2}" y1="${yPr(v)}" x2="${W - padR + step/2}" y2="${yPr(v)}" stroke="${line}" stroke-dasharray="${v === 0 ? '' : '3 4'}"/>`;
    const ly = yPr(v) + (v === 1 ? 12 : -3);
    o += `<text class="yax" x="${W - 4}" y="${ly}" text-anchor="end" font-size="11" font-weight="700" fill="${mute}">${v * 100} %</text>`;
    o += `<text class="yax" x="3" y="${ly}" font-size="11" font-weight="800" fill="var(--rain)">${fmt1(pMax * v).replace(',0', '')}${v === 1 ? ' mm' : ''}</text>`;
  });
  // feine Balken = Menge je Stunde (Mittel); dünner Strich darüber bis zum Modell mit der größten Menge
  S.forEach((s, k) => {
    if(s.pmax == null || s.pmax < RAIN_MM) return;
    const col = s.snow > 0.05 ? 'var(--snow)' : 'var(--rain)';
    const h = Math.max(2, yBot - yMm(s.p ?? 0)), yTopBar = yBot - h, yMx = yMm(s.pmax);
    if(yMx < yTopBar - 3){
      o += `<line x1="${x(k)}" y1="${yTopBar}" x2="${x(k)}" y2="${yMx}" stroke="${col}" stroke-width="1.5" opacity=".5"/>`;
      o += `<line x1="${x(k) - 4}" y1="${yMx}" x2="${x(k) + 4}" y2="${yMx}" stroke="${col}" stroke-width="1.5" stroke-linecap="round" opacity=".6"/>`;
    }
    o += `<rect x="${x(k) - 5}" y="${yTopBar}" width="10" height="${h}" rx="2" fill="${col}"/>`;
  });
  const pts = S.map((s, k) => s.pr == null ? null : [x(k), yPr(s.pr)]).filter(Boolean);
  if(pts.length){
    o += `<path d="M${pts[0][0]},${yBot} L${pts.map(p => p.join(',')).join(' L')} L${pts[pts.length - 1][0]},${yBot}Z" fill="var(--rain)" opacity=".1"/>`;
    o += `<path d="M${pts.map(p => p.join(',')).join(' L')}" fill="none" stroke="currentColor" stroke-opacity=".7" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  if(d.mos && d.models.includes('dwd_mosmix')){
    const mp = S.map((_, k) => { const v = d.mos.prob[i0 + k]; return v == null ? null : `${x(k)},${yPr(v)}`; });
    let path = '', pen = false;
    mp.forEach(pt => { if(pt){ path += (pen ? ' L' : ' M') + pt; pen = true; } else pen = false; });
    if(path) o += `<path d="${path}" fill="none" stroke="#0f9d58" stroke-width="2" stroke-dasharray="5 4"/>`;
  }
  S.forEach((s, k) => { if(k % 3 === 0 && s.pr != null && s.pr >= .05) o += `<text x="${x(k)}" y="${Math.max(yPr(s.pr) - 6, yTop - 2)}" text-anchor="middle" font-size="11" font-weight="800" fill="currentColor" stroke="var(--card)" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${Math.round(s.pr * 100)}</text>`; });
  setDayRow(svg, o, d, i0, N, x, step);
  svg._pbase = i0;
  setProbe(svg, S.map((_, k) => x(k)), k => { const s = S[k], mp = d.mos?.prob?.[i0 + k];
    return {t: tWhen(d.times[i0 + k]), rows: [['Regenrisiko', s.pr != null ? Math.round(s.pr * 100) + ' %' : '–', 'var(--rain)'], d.mos && d.models.includes('dwd_mosmix') && mp != null ? ['DWD MOSMIX', Math.round(mp * 100) + ' %', '#0f9d58'] : null,
      ['Menge', (s.p ?? 0) >= .05 ? fmt1(s.p) + ' mm' : '–'], ['Max. Modell', (s.pmax ?? 0) >= .05 ? fmt1(s.pmax) + ' mm' : '–'], (s.snow ?? 0) > .05 ? ['Schnee', fmt1(s.snow) + ' cm', 'var(--snow)'] : null]}; });

  // Kennzahlen: nächste 24 Stunden
  const n24 = Math.min(24, N);
  const sum = S.slice(0, n24).reduce((a, s) => a + (s.p ?? 0), 0);
  const perSum = d.models.map((_, mi) => { let t = 0, ok = false; for(let k = 0; k < n24; k++){ const v = d.H.precipitation[mi][i0 + k]; if(v != null){ t += v; ok = true; } } return ok ? t : null; }).filter(v => v != null);
  let best = 0; S.slice(0, n24).forEach((s, k) => { if((s.pr ?? 0) > (S[best].pr ?? 0)) best = k; });
  const snow = S.slice(0, n24).some(s => s.snow > 0.05);
  const maxP = S[best]?.pr ?? 0;
  $('rainHead').innerHTML = `
    <div><b>${fmt1(sum)} mm</b><span>${snow ? 'Niederschlag (teils Schnee)' : 'Niederschlag'} in 24 h${perSum.length > 1 && Math.max(...perSum) >= 0.1 ? ` · Modelle ${fmt1(Math.min(...perSum))}–${fmt1(Math.max(...perSum))} mm` : ''}</span></div>
    <div><b>${Math.round(maxP * 100)} %</b><span>${maxP >= .05 ? `Regenrisiko, Höchstwert ${d.times[i0 + best].slice(0, 10) !== d.times[i0].slice(0, 10) ? 'morgen ' : ''}gegen ${+hh(d.times[i0 + best])} Uhr` : 'Regenrisiko in 24 h'}</span></div>`;
  const mosTxt = d.mos && d.models.includes('dwd_mosmix') ? ` Grün gestrichelt: Regenwahrscheinlichkeit laut DWD MOSMIX${d.mos.station ? ` (Station ${d.mos.station.name}, ${d.mos.station.dist} km entfernt)` : ''}.` : '';
  $('rainHint').textContent = 'Links die Menge in mm je Stunde: Balken = Mittel der Modelle, dünner Strich darüber = Modell mit der größten Menge. Rechts die Wahrscheinlichkeit (Linie). ' + (useEns(d)
    ? `Wahrscheinlichkeit = Anteil von ${d.ens.n} Ensemble-Läufen (DWD ICON-EPS und ECMWF-Ensemble), die in der Stunde mindestens 0,1 mm berechnen. Ein Ensemble rechnet dasselbe Modell vielfach mit leicht veränderten Startwerten.`
    : `Wahrscheinlichkeit = Anteil der ${d.models.length > 1 ? d.models.length + ' gewählten Modelle' : 'gewählten Modelle'}, die mindestens 0,1 mm berechnen.${d.models.length === 1 ? ' Bei nur einem Modell gibt es nur 0 % oder 100 %.' : ''}${d.filtered ? ' Für die Ensemble-Wahrscheinlichkeit oben „Alle“ wählen.' : ''}`) + mosTxt;
}

/* ----- Wind-Diagramm ----- */
// Böen-Stufen wie in den DWD-Warnkriterien (km/h)
const GUST = [
  {v: 0,   t: 'schwach',             c: '#9fb4c9'},
  {v: 30,  t: 'mäßig',               c: '#53b3c7'},
  {v: 50,  t: 'Windböen',            c: '#f2c230'},
  {v: 65,  t: 'Sturmböen',           c: '#ff8a1f'},
  {v: 90,  t: 'schwere Sturmböen',   c: '#e5342b'},
  {v: 105, t: 'orkanartige Böen',    c: '#a3226f'},
  {v: 120, t: 'Orkanböen',           c: '#5c0f45'}
];
const gustCat = g => GUST.reduce((a, x) => g >= x.v ? x : a, GUST[0]);
const BFT = [[1,'Windstille'],[6,'leiser Zug'],[12,'leichte Brise'],[20,'schwacher Wind'],[29,'mäßiger Wind'],[39,'frischer Wind'],[50,'starker Wind'],[62,'steifer Wind'],[75,'stürmischer Wind'],[89,'Sturm'],[103,'schwerer Sturm'],[118,'orkanartiger Sturm'],[1e9,'Orkan']];
const bft = w => { const i = BFT.findIndex(([lim]) => w < lim); return {n: i, t: BFT[i][1]}; };

function drawWind(d, i0){
  const svg = $('windChart');
  const N = Math.min(48, d.times.length - i0);
  const S = [];
  for(let k = 0; k < N; k++) S.push(hourStats(d, i0 + k));
  const step = 46, padL = 26, padR = 26;   // wie die Temperatur: Stunden stehen untereinander
  const W = padL + padR + step * (N - 1), H = 202;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yTop = 32, yBot = 152, yArrow = 172, yTime = 214;
  const gMax = Math.max(75, ...S.map(s => (s.gust ?? 0) + 8));
  const y = v => yBot - Math.min(v, gMax) / gMax * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00'){
    o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
  }
  // Zeiträume mit amtlicher Windwarnung als farbiges Band oben
  const wa = (alerts?.list || []).filter(isWind);
  if(wa.length){
    S.forEach((s, k) => {
      const key = d.times[i0 + k].slice(0, 13);
      const hit = wa.filter(a => (!a.onset || hourKey(a.onset) <= key) && (!a.expires || hourKey(a.expires) > key));
      if(hit.length){ const v = SEV[hit[0].severity] || SEV.minor; o += `<rect x="${x(k) - step/2}" y="2" width="${step + .5}" height="10" fill="${v.c}"/>`; }
    });
    o += `<text x="${padL - 14}" y="24" font-size="11" font-weight="800" fill="${mute}">DWD-Warnung</text>`;
  }
  // Schwellen
  [50, 65, 90, 105].filter(v => v < gMax).forEach(v => {
    const c = gustCat(v);
    o += `<line x1="${padL - step/2}" y1="${y(v)}" x2="${W - padR + step/2}" y2="${y(v)}" stroke="${c.c}" stroke-width="1.5" stroke-dasharray="4 4"/>`;
    o += `<text class="yax" x="${W - 4}" y="${y(v) - 4}" text-anchor="end" font-size="11" font-weight="800" fill="${c.c}">${v}</text>`;
  });
  o += `<line x1="${padL - step/2}" y1="${yBot}" x2="${W - padR + step/2}" y2="${yBot}" stroke="${line}"/>`;
  // Balken: breit und hell = Böen, schmal und kräftig = Mittelwind
  S.forEach((s, k) => {
    if(s.gust != null){
      const c = gustCat(s.gust);
      o += `<rect x="${x(k) - step * .38}" y="${y(s.gust)}" width="${step * .76}" height="${yBot - y(s.gust)}" rx="4" fill="${c.c}" opacity=".45"/>`;
    }
    if(s.wind != null){
      const c = gustCat(s.wind * 1.4);
      o += `<rect x="${x(k) - step * .2}" y="${y(s.wind)}" width="${step * .4}" height="${yBot - y(s.wind)}" rx="3" fill="${c.c}"/>`;
    }
    if(k % 3 === 0 && s.gust != null) o += `<text x="${x(k)}" y="${y(s.gust) - 5}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${r0(s.gust)}</text>`;
  });
  // Richtungspfeile und Mittelwind alle 3 h
  S.forEach((s, k) => { if(k % 3 === 0 && s.wind != null){
    o += `<g transform="translate(${x(k)} ${yArrow}) rotate(${(s.dir ?? 0) + 180})"><path d="M0 -8 L5 6 L0 3 L-5 6Z" fill="${mute}"/></g>`;
    o += `<text x="${x(k)}" y="${yArrow + 24}" text-anchor="middle" font-size="11" font-weight="700" fill="${mute}">${compass(s.dir)} ${r0(s.wind)}</text>`;
  }});
  setDayRow(svg, o, d, i0, N, x, step);
  svg._pbase = i0;
  setProbe(svg, S.map((_, k) => x(k)), k => { const s = S[k]; return {t: tWhen(d.times[i0 + k]), rows: [['Mittelwind', s.wind != null ? r0(s.wind) + ' km/h' : '–'], ['Böen', s.gust != null ? r0(s.gust) + ' km/h' : '–', '#e5342b'], ['Richtung', s.dir != null ? compass(s.dir) : '–']]}; });

  // Kennzahlen
  let bg = 0, bw = 0;
  S.forEach((s, k) => { if((s.gust ?? 0) > (S[bg].gust ?? 0)) bg = k; if((s.wind ?? 0) > (S[bw].wind ?? 0)) bw = k; });
  const g = S[bg]?.gust ?? 0, w = S[bw]?.wind ?? 0, gc = gustCat(g), wb = bft(w);
  const when = k => `${d.times[i0 + k].slice(0, 10) !== d.times[i0].slice(0, 10) ? WD[dateOf(d.times[i0 + k]).getDay()] + ' ' : ''}${+hh(d.times[i0 + k])} Uhr`;
  const gMod = d.models.map((_, mi) => Math.max(...S.map((s, k) => d.H.wind_gusts_10m[mi][i0 + k] ?? 0)));
  $('windHead').innerHTML = `
    <div><b style="color:${g >= 50 ? gc.c : 'var(--ink)'}">${r0(g)} km/h</b><span>stärkste Böe, ${when(bg)} · ${gc.t}${d.models.length > 1 && r0(Math.min(...gMod)) !== r0(Math.max(...gMod)) ? ` · Modelle ${r0(Math.min(...gMod))}–${r0(Math.max(...gMod))}` : ''}</span></div>
    <div><b>Bft ${wb.n}</b><span>${wb.t} (bis ${r0(w)} km/h Mittelwind), ${when(bw)}</span></div>`;
  $('windVerdict').textContent = g >= 90 ? 'Unwettergefahr durch Sturm. Gegenstände sichern, Wald meiden.'
    : g >= 65 ? 'Stürmisch: Sturmböen möglich, lose Gegenstände sichern.'
    : g >= 50 ? 'Windig mit einzelnen kräftigen Böen.'
    : 'Kein Sturm in Sicht.';
}

/* ----- Bewölkung: Mittel und Spanne der Modelle, Sonnenschein als Striche ----- */
function cloudWord(v){ return v < 15 ? 'sonnig' : v < 40 ? 'heiter' : v < 70 ? 'wolkig' : v < 90 ? 'stark bewölkt' : 'bedeckt'; }
function drawCloud(d, i0){
  const svg = $('cloudChart'), cc = d.H.cloud_cover;
  const N = Math.min(48, d.times.length - i0);
  const S = []; for(let k = 0; k < N; k++) S.push(hourStats(d, i0 + k));
  const step = 46, padL = 26, padR = 26;   // wie die Temperatur
  const W = padL + padR + step * (N - 1), H = 130;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const ySun = 12, yTop = 34, yBot = 120, yTime = 142;
  const y = v => yBot - Math.min(Math.max(v, 0), 100) / 100 * (yBot - yTop);
  const rng = S.map((_, k) => { const v = cc ? vals(cc.map(a => a[i0 + k])) : []; return v.length ? [Math.min(...v), Math.max(...v)] : null; });
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00') o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
  [0, 50, 100].forEach(v => {
    o += `<line x1="${padL - step/2}" y1="${y(v)}" x2="${W - padR + step/2}" y2="${y(v)}" stroke="${line}" ${v ? 'stroke-dasharray="3 4"' : ''}/>`;
    o += `<text class="yax" x="${W - 4}" y="${y(v) + (v === 100 ? 13 : -4)}" text-anchor="end" font-size="11" font-weight="700" fill="${mute}">${v} %</text>`;
  });
  // Sonnenschein: Strich oben, Länge = Minuten
  S.forEach((s, k) => { const m = (s.sun ?? 0) / 60; if(m >= 1) o += `<rect x="${x(k) - step * .36}" y="${ySun}" width="${step * .72 * Math.min(m, 60) / 60}" height="7" rx="3.5" fill="#f5a800"/>`; });
  o += `<text x="${padL - 14}" y="${ySun - 3}" font-size="10" font-weight="700" fill="${mute}">Sonne</text>`;
  const runs = []; let cur = null;
  S.forEach((s, k) => { if(s.cloud == null){ cur = null; return; } if(!cur) runs.push(cur = []); cur.push(k); });
  runs.forEach(ks => {
    const band = ks.filter(k => rng[k]);
    if(band.length > 1) o += `<path d="M${band.map(k => `${x(k)},${y(rng[k][1]).toFixed(1)}`).join('L')}L${band.slice().reverse().map(k => `${x(k)},${y(rng[k][0]).toFixed(1)}`).join('L')}Z" fill="currentColor" opacity=".1"/>`;
    const top = ks.map(k => `${x(k)},${y(S[k].cloud).toFixed(1)}`).join('L');
    o += `<path d="M${x(ks[0])},${yBot}L${top}L${x(ks[ks.length - 1])},${yBot}Z" fill="currentColor" opacity=".22"/>`;
    o += `<path d="M${top}" fill="none" stroke="currentColor" stroke-opacity=".65" stroke-width="2.2" stroke-linejoin="round"/>`;
  });
  S.forEach((s, k) => { if(k % 3 === 0 && s.cloud != null) o += `<text x="${x(k)}" y="${s.cloud > 80 ? y(s.cloud) + 18 : y(s.cloud) - 7}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor" stroke="var(--card)" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${Math.round(s.cloud)}</text>`; });
  setDayRow(svg, o, d, i0, N, x, step);
  svg._pbase = i0;
  setProbe(svg, S.map((_, k) => x(k)), k => { const s = S[k], r = rng[k];
    return {t: tWhen(d.times[i0 + k]), rows: [['Bewölkung', s.cloud != null ? `${Math.round(s.cloud)} %` : '–'], ['Himmel', s.cloud != null ? cloudWord(s.cloud) : '–'], ['Spanne Wolken', r ? `${Math.round(r[0])}–${Math.round(r[1])} %` : '–'], ['Sonne', s.sun != null ? Math.round(s.sun / 60) + ' min' : '–', '#f5a800']]}; });
  // Kennzahlen: Sonnenstunden heute und morgen (Rest des Tages ab jetzt)
  const day0 = d.times[i0].slice(0, 10);
  const part = same => { const ks = S.map((_, k) => k).filter(k => (d.times[i0 + k].slice(0, 10) === day0) === same && (same || d.times[i0 + k].slice(0, 10) === S.map((_, j) => d.times[i0 + j].slice(0, 10)).find(v => v !== day0)));
    const sun = ks.reduce((a, k) => a + (S[k].sun ?? 0), 0) / 3600, dc = vals(ks.filter(k => S[k].day).map(k => S[k].cloud));
    return {sun, c: dc.length ? mean(dc) : null}; };
  const a = part(true), b = part(false);
  const cell = (lbl, p) => `<div><b>${fmt1(p.sun).replace(',0', '')} h</b><span>Sonne ${lbl}${p.c != null ? ` · tagsüber ${cloudWord(p.c)} (Ø ${Math.round(p.c)} %)` : ''}</span></div>`;
  $('cloudHead').innerHTML = cell('heute (ab jetzt)', a) + cell('morgen', b);
}

/* ----- UV-Index: Balken nach WHO-Stufen ----- */
function drawUV(d, i0){
  const svg = $('uvChart');
  const uv = d.uv;
  const N = Math.min(48, d.times.length - i0);
  if(!uv || uv.h.slice(i0, i0 + N).every(v => v == null)){
    svg.innerHTML = ''; svg.setAttribute('width', 0);
    $('uvHead').innerHTML = '<div><b>–</b><span>UV-Index gerade nicht verfügbar</span></div>';
    $('uvVerdict').textContent = '';
    return;
  }
  const V = Array.from({length: N}, (_, k) => uv.h[i0 + k]);
  const step = 46, padL = 26, padR = 26;   // wie die Temperatur: Stunden stehen untereinander
  const W = padL + padR + step * (N - 1), H = 130;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yTop = 22, yBot = 120, yTime = 142;
  const vMax = Math.max(6.5, ...V.map(v => (v ?? 0) * 1.15 + .5));
  const y = v => yBot - Math.min(v, vMax) / vMax * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  V.forEach((v, k) => { if(!(v > 0.05)) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00'){
    o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
  }
  [3, 6, 8, 11].filter(v => v < vMax).forEach(v => {
    const c = uvCat(v);
    o += `<line x1="${padL - step/2}" y1="${y(v)}" x2="${W - padR + step/2}" y2="${y(v)}" stroke="${c.c}" stroke-width="1.5" stroke-dasharray="4 4"/>`;
    o += `<text class="yax" x="${W - 4}" y="${y(v) - 4}" text-anchor="end" font-size="11" font-weight="800" fill="${c.c}">${v}</text>`;
  });
  o += `<line x1="${padL - step/2}" y1="${yBot}" x2="${W - padR + step/2}" y2="${yBot}" stroke="${line}"/>`;
  V.forEach((v, k) => {
    if(v == null || v < 0.05) return;
    const c = uvCat(v);
    o += `<rect x="${x(k) - step * .36}" y="${y(v)}" width="${step * .72}" height="${yBot - y(v)}" rx="4" fill="${c.c}"/>`;
    const peak = (V[k - 1] ?? -1) <= v && (V[k + 1] ?? -1) < v;
    if(v >= 0.5 && (peak || k % 2 === 0)) o += `<text x="${x(k)}" y="${y(v) - 5}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${c.n}</text>`;
  });
  setDayRow(svg, o, d, i0, N, x, step);
  svg._pbase = i0;
  setProbe(svg, V.map((_, k) => x(k)), k => { const v = V[k], c = v == null ? null : uvCat(v); return {t: tWhen(d.times[i0 + k]), rows: [['UV-Index', c ? `${fmt1(v)} (${c.t})` : '–', c?.c]]}; });

  // Kennzahlen: heute und morgen
  const today = d.times[i0].slice(0, 10);
  const peakOf = day => { let best = -1; V.forEach((v, k) => { if(v != null && d.times[i0 + k].startsWith(day) && (best < 0 || v > V[best])) best = k; }); return best; };
  const tm = dateOf(today); tm.setDate(tm.getDate() + 1);
  const tmStr = `${tm.getFullYear()}-${String(tm.getMonth() + 1).padStart(2, '0')}-${String(tm.getDate()).padStart(2, '0')}`;
  const cell = (k, lbl) => {
    if(k < 0) return '';
    const c = uvCat(V[k]);
    return `<div><b style="color:${c.n >= 3 ? c.c : 'var(--ink)'}">UV ${c.n}</b><span>${lbl}: ${c.t}${V[k] >= 0.5 ? `, Höchstwert gegen ${+hh(d.times[i0 + k])} Uhr` : ''}</span></div>`;
  };
  const kT = peakOf(today), kM = peakOf(tmStr);
  $('uvHead').innerHTML = cell(kT, 'heute (ab jetzt)') + cell(kM, 'morgen');
  const top = Math.max(kT >= 0 ? V[kT] : 0, kM >= 0 ? V[kM] : 0);
  $('uvVerdict').textContent = uvAdvice(uvCat(top).n);
}

/* ----- Modell-Auswahl (Chips) ----- */
function renderChips(raw){
  const all = !sel || raw.models.every(id => sel.includes(id));
  $('chips').innerHTML = `<button class="chip${all ? ' on' : ''}" data-chip="all" aria-pressed="${all}">Alle</button>` +
    [...raw.models].sort((a, b) => modelRank(a) - modelRank(b)).map(id => {
      const m = MODELS.find(z => z.id === id), on = !all && sel.includes(id);
      return `<button class="chip${on ? ' on' : ''}" data-chip="${id}" aria-pressed="${on}"><span class="dot" style="background:${m.c}"></span>${esc(m.name)}</button>`;
    }).join('');
}

/* ----- Tagesliste ----- */
const DROP = '<svg class="drop" viewBox="0 0 12 16" aria-hidden="true"><path d="M6 1C6 1 1 7.5 1 10.5a5 5 0 0 0 10 0C11 7.5 6 1 6 1z" fill="currentColor"/></svg>';
/* Ab Tag 11 nur noch Tendenz: dort rechnen praktisch nur noch ECMWF (und GFS, falls eingeschaltet) */
const TREND_AT = 10;
function trendText(d, j){
  const s = dayStats(d, j);
  const names = d.models.filter((_, mi) => s.perMax[mi] != null).map(id => MODELS.find(m => m.id === id).name);
  return `Ab hier Tendenz: Nur noch ${names.length ? names.join(', ') : 'wenige Modelle'} ${names.length === 1 ? 'rechnet' : 'rechnen'} so weit. Trefferquote deutlich geringer.`;
}
function renderDays(d, todayStr, nowT){
  const start = Math.max(0, d.days.indexOf(todayStr));
  const list = [];
  for(let j = start; j < d.days.length; j++){ const s = dayStats(d, j); if(s.n) list.push({date: d.days[j], j, s}); }
  const lo = Math.min(...list.map(x => x.s.minLo)), hi = Math.max(...list.map(x => x.s.maxHi));
  const pct = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1);
  const open = null;
  $('h10').textContent = `${list.length} Tage`;
  $('days').innerHTML = list.map(({date, j, s}) => {
    const dp = useEns(d) ? d.ens.dprob[j] : null;
    const share = dp != null ? dp : (s.pN ? s.wetN / s.pN : 0);
    const wet = s.p != null && s.p >= 0.1 && (share >= .1 || s.wetN > 0);
    const mid = `<span class="dicon">${iconSVG(s.code, true)}</span>` + (wet
      ? `<span class="drain"><b>${fmt1(s.p)}<small> mm</small></b><span>${DROP}${Math.round(share * 100)} %</span></span>`
      : '<span class="drain"></span>');
    const isToday = date === todayStr && nowT != null;
    const trend = j - start >= TREND_AT;
    const sep = j - start === TREND_AT ? `<li class="trend-sep">${trendText(d, j)}</li>` : '';
    return `${sep}<li class="day${trend ? ' trend' : ''}">
      <button aria-expanded="${open === date}" data-day="${date}" aria-label="${dayName(date, todayStr)}, ${dayShort(date)}">
        <span class="dname">${date === todayStr ? 'Heute' : WD[dateOf(date).getDay()]}<small class="ddate">${dateOf(date).getDate()}.${dateOf(date).getMonth() + 1}.</small></span>
        ${mid}
        <span class="dmin">${r0(s.min)}°</span>
        <span class="range" title="Spanne der Modelle: Tiefst ${r0(s.minLo)}…${r0(s.minHi)}°, Höchst ${r0(s.maxLo)}…${r0(s.maxHi)}°">
          <span class="spread" style="left:${pct(s.minLo)}%;width:${(pct(s.maxHi) - pct(s.minLo)).toFixed(1)}%"></span>
          <span class="mean" style="left:${pct(s.min)}%;width:${Math.max(2, pct(s.max) - pct(s.min)).toFixed(1)}%;background:linear-gradient(90deg,${tCol(s.min)},${tCol(s.max)})"></span>
          ${isToday ? `<span class="nowdot" style="left:${pct(Math.min(Math.max(nowT, lo), hi))}%" title="jetzt ${r0(nowT)}°"></span>` : ''}
        </span>
        <span class="dmax">${r0(s.max)}°</span>
      </button>
      ${open === date ? dayDetail(d, j, s) : ''}
    </li>`;
  }).join('');
}
/* ----- Tagesansicht „Regen & Sonne“: 7 Tage, ein Balken je Stunde ----- */
function renderRS(d, todayStr){
  const t0 = d.times.findIndex(t => t.startsWith(todayStr)); if(t0 < 0) return;
  const i0 = wxView?.i0 ?? t0;
  const N = d.times.length - t0, nD = Math.ceil(N / 24);
  const S = []; for(let k = 0; k < N; k++){ const s = hourStats(d, t0 + k); S.push({...s, pr: rainP(d, t0 + k, s)}); }
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667', line = css.getPropertyValue('--line').trim() || '#ddd';
  const pxh = 108 / 24, padL = 0, padR = 0, W = N * pxh;   // wie die Tagesspalten im Verlauf
  const x = k => padL + k * pxh, xd = j => padL + j * 24 * pxh;
  const SUN = '#f5a800';
  const days = []; for(let j = 0; j < nD; j++){ const dd = d.times[t0 + j * 24]?.slice(0, 10); const jj = d.days.indexOf(dd); days.push({dd, jj, s: jj >= 0 ? dayStats(d, jj) : null}); }
  const dayLines = H => days.map((_, j) => j ? `<line x1="${xd(j)}" y1="0" x2="${xd(j)}" y2="${H}" stroke="${line}" stroke-width="1.2"/>` : '').join('');
  const hourLbl = y => { let o = ''; for(let k = 0; k <= N; k += 6) if(k < N) o += `<text x="${x(k) + (k % 24 ? 0 : 3)}" y="${y}" text-anchor="${k % 24 ? 'middle' : 'start'}" font-size="10" fill="${mute}">${String(k % 24).padStart(2, '0')}</text>`; return o; };
  // Nachtstunden als eine Fläche je Nacht (einzelne Stunden-Rechtecke ergeben feine Streifen)
  const nights = (y0, y1) => { let o = '', a = -1;
    S.forEach((s, k) => { if(!s.day && a < 0) a = k; if((s.day || k === S.length - 1) && a >= 0){ const e = s.day ? k : k + 1; o += `<rect x="${x(a)}" y="${y0}" width="${(e - a) * pxh}" height="${y1 - y0}" fill="var(--night)"/>`; a = -1; } });
    return o; };
  const past = (y0, y1) => i0 > t0 ? `<rect x="${padL}" y="${y0}" width="${(i0 - t0) * pxh}" height="${y1 - y0}" fill="var(--card)" opacity=".55"/>` : '';
  // --- Niederschlag ---
  {
    const H = 178, yT = 10, yB = 120, svg = $('rsRain');
    const pMax = Math.max(1, Math.ceil(Math.max(...S.map(s => s.p ?? 0)) * 2) / 2);
    const yMm = v => yB - Math.min(v, pMax) / pMax * (yB - yT), yPr = v => yB - v * (yB - yT);
    let o = '';
    [0, .5, 1].forEach(f => { const v = pMax * f, y = yMm(v);
      o += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${line}" ${f ? 'stroke-dasharray="2 4"' : ''}/>`;
      o += `<text class="yax" x="3" y="${y - 3}" font-size="10" font-weight="700" fill="var(--rain)">${fmt1(v).replace(',0', '')}${f === 1 ? ' mm' : ''}</text>`;
      o += `<text class="yax" x="${W - 3}" y="${y - 3}" text-anchor="end" font-size="10" font-weight="700" fill="${mute}">${f * 100}%</text>`; });
    o += dayLines(H - 4);
    S.forEach((s, k) => { const v = s.p ?? 0; if(v < 0.05) return; const h = Math.max(1.5, yB - yMm(v));
      o += `<rect x="${x(k) + .4}" y="${yB - h}" width="${pxh - .8}" height="${h}" fill="${(s.snow ?? 0) > 0.05 ? 'var(--snow)' : 'var(--rain)'}"/>`; });
    const pts = S.map((s, k) => s.pr == null ? null : `${(x(k) + pxh / 2).toFixed(1)},${yPr(s.pr).toFixed(1)}`);
    let path = '', pen = false; pts.forEach(pt => { if(pt){ path += (pen ? ' L' : ' M') + pt; pen = true; } else pen = false; });
    if(path) o += `<path d="${path}" fill="none" stroke="var(--ink)" stroke-opacity=".55" stroke-width="1.6" stroke-linejoin="round"/>`;
    o += past(yT - 4, yB);
    o += hourLbl(yB + 14);
    days.forEach((dy, j) => { const s = dy.s; if(!s) return;
      const share = useEns(d) && d.ens.dprob[dy.jj] != null ? d.ens.dprob[dy.jj] : (s.pN ? s.wetN / s.pN : 0);
      const cx = xd(j) + 12 * pxh;
      o += `<text x="${cx}" y="${yB + 36}" text-anchor="middle" font-size="13" font-weight="800" fill="var(--rain)">${fmt1(s.p ?? 0)}<tspan font-size="10" font-weight="700"> mm</tspan></text>`;
      o += `<text x="${cx}" y="${yB + 52}" text-anchor="middle" font-size="11" font-weight="700" fill="${mute}">${Math.round(share * 100)} %</text>`; });
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = o;
    svg._pbase = t0;
    setProbe(svg, S.map((_, k) => x(k) + pxh / 2), k => { const s = S[k];
      return {t: tWhen(d.times[t0 + k]), rows: [['Menge', (s.p ?? 0) >= .05 ? fmt1(s.p) + ' mm' : '–', 'var(--rain)'], ['Wahrscheinlichkeit', s.pr != null ? Math.round(s.pr * 100) + ' %' : '–'], (s.snow ?? 0) > .05 ? ['Schnee', fmt1(s.snow) + ' cm', 'var(--snow)'] : null]}; });
  }
  // --- Sonnenschein ---
  {
    const H = 172, yT = 14, yB = 112, svg = $('rsSun');
    const yM = v => yB - Math.min(v, 60) / 60 * (yB - yT);
    let o = '';
    // Nacht grau hinterlegen
    o += nights(yT, yB);
    [0, 30, 60].forEach(v => { const y = yM(v);
      o += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${line}" ${v ? 'stroke-dasharray="2 4"' : ''}/>`;
      o += `<text class="yax" x="3" y="${y - 3}" font-size="10" font-weight="700" fill="${SUN}">${v}${v === 60 ? ' min' : ''}</text>`; });
    o += dayLines(H - 4);
    S.forEach((s, k) => { const m = (s.sun ?? 0) / 60; if(m < 1) return; const h = yB - yM(m);
      o += `<rect x="${x(k) + .4}" y="${yB - h}" width="${pxh - .8}" height="${h}" rx="1" fill="${SUN}"/>`; });
    o += past(yT, yB);
    o += hourLbl(yB + 14);
    days.forEach((dy, j) => { const s = dy.s; if(!s) return; const cx = xd(j) + 12 * pxh;
      const sun = s.sun != null ? fmt1(s.sun / 3600).replace(',0', '') + ' h' : '–';
      o += `<text x="${cx}" y="${yB + 36}" text-anchor="middle" font-size="13" font-weight="800" fill="${SUN}">☀ ${sun}</text>`;
      if(s.sunrise && s.sunset) o += `<text x="${cx}" y="${yB + 52}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${mute}">${hm(s.sunrise)}–${hm(s.sunset)}</text>`; });
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = o;
    svg._pbase = t0;
    setProbe(svg, S.map((_, k) => x(k) + pxh / 2), k => { const s = S[k];
      return {t: tWhen(d.times[t0 + k]), rows: [['Sonne', s.sun != null ? Math.round(s.sun / 60) + ' min' : '–', SUN], ['Bewölkung', s.cloud != null ? Math.round(s.cloud) + ' %' : '–']]}; });
  }
  // --- Bewölkung: Fläche = Mittel der Modelle, helle Fläche = Spanne vom klarsten bis zum trübsten Modell ---
  {
    const H = 158, yT = 12, yB = 98, svg = $('rsCloud'), cc = d.H.cloud_cover;
    const y = v => yB - Math.min(Math.max(v, 0), 100) / 100 * (yB - yT);
    const rng = S.map((_, k) => { const v = cc ? vals(cc.map(a => a[t0 + k])) : []; return v.length ? [Math.min(...v), Math.max(...v)] : null; });
    const xc = k => x(k) + pxh / 2;
    let o = '';
    o += nights(yT, yB);
    [0, 50, 100].forEach(v => { const yy = y(v);
      o += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="${line}" ${v ? 'stroke-dasharray="2 4"' : ''}/>`;
      o += `<text class="yax" x="3" y="${yy + (v === 100 ? 11 : -3)}" font-size="10" font-weight="700" fill="${mute}">${v}${v === 100 ? ' %' : ''}</text>`; });
    o += dayLines(H - 4);
    // zusammenhängende Abschnitte (Lücken ohne Daten unterbrechen die Fläche)
    const runs = []; let cur = null;
    S.forEach((s, k) => { if(s.cloud == null){ cur = null; return; } if(!cur) runs.push(cur = []); cur.push(k); });
    runs.forEach(ks => {
      const band = ks.filter(k => rng[k]);
      if(band.length > 1) o += `<path d="M${band.map(k => `${xc(k).toFixed(1)},${y(rng[k][1]).toFixed(1)}`).join('L')}L${band.slice().reverse().map(k => `${xc(k).toFixed(1)},${y(rng[k][0]).toFixed(1)}`).join('L')}Z" fill="currentColor" opacity=".1"/>`;
      const top = ks.map(k => `${xc(k).toFixed(1)},${y(S[k].cloud).toFixed(1)}`).join('L');
      o += `<path d="M${xc(ks[0]).toFixed(1)},${yB}L${top}L${xc(ks[ks.length - 1]).toFixed(1)},${yB}Z" fill="currentColor" opacity=".24"/>`;
      o += `<path d="M${top}" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="1.6" stroke-linejoin="round"/>`;
    });
    o += past(yT, yB);
    o += hourLbl(yB + 14);
    const word = cloudWord;
    days.forEach((dy, j) => { const cx = xd(j) + 12 * pxh;
      const dayC = vals(S.slice(j * 24 + 8, j * 24 + 17).map(s => s.cloud));   // tagsüber 8 bis 16 Uhr
      if(!dayC.length) return;
      const m = mean(dayC);
      o += `<text x="${cx}" y="${yB + 36}" text-anchor="middle" font-size="13" font-weight="800" fill="currentColor">${word(m)}</text>`;
      o += `<text x="${cx}" y="${yB + 52}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${mute}">tagsüber Ø ${Math.round(m)} %</text>`; });
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = o;
    svg._pbase = t0;
    setProbe(svg, S.map((_, k) => xc(k)), k => { const s = S[k], r = rng[k];
      return {t: tWhen(d.times[t0 + k]), rows: [['Bewölkung', s.cloud != null ? Math.round(s.cloud) + ' %' : '–'], ['Spanne Wolken', r ? `${Math.round(r[0])}–${Math.round(r[1])} %` : '–'], ['Sonne', s.sun != null ? Math.round(s.sun / 60) + ' min' : '–', SUN]]}; });
  }
}
// alle Verlaufsgrafiken wischen gemeinsam.
// Nur die Grafik, die gerade angefasst wird, gibt die Position vor; die anderen folgen nur.
// (Früher lösten auch die mitgezogenen Grafiken Rückmeldungen aus – auf dem iPhone kamen die verspätet an
//  und zogen die gewischte Grafik zurück: Ruckeln.)
function linkScroll(sec, SEL, LEAD){
  const ws = () => [...document.querySelectorAll(SEL)];
  let driver = null;
  const expect = new WeakMap();   // Werte, die wir selbst gesetzt haben
  const grab = e => { const w = e.target.closest?.(SEL); if(w) driver = w; };
  sec.addEventListener('touchstart', grab, {capture: true, passive: true});
  sec.addEventListener('pointerdown', grab, {capture: true, passive: true});
  sec.addEventListener('wheel', grab, {capture: true, passive: true});
  sec.addEventListener('scroll', e => {
    const t = e.target; if(!t.matches?.(SEL)) return;
    if(t !== driver){
      const x = expect.get(t);
      if(x != null && Math.abs(t.scrollLeft - x) <= 1) return;   // Echo unserer eigenen Änderung
      driver = t;                                                 // ohne Berührung verschoben (Maus, Tastatur)
    }
    const sl = t.scrollLeft;
    for(const w of ws()) if(w !== t && Math.abs(w.scrollLeft - sl) > .5){ w.scrollLeft = sl; expect.set(w, w.scrollLeft); }
  }, {capture: true, passive: true});
  return () => { const s = document.querySelector(LEAD); if(!s) return;
    for(const w of ws()) if(w !== s){ w.scrollLeft = s.scrollLeft; expect.set(w, w.scrollLeft); } };
}
window.syncDays = linkScroll(document.querySelector('[data-sec="days"]'), '#daysStrip .strip, #daysRS .rs-wrap', '#daysStrip .strip');
window.syncHours = linkScroll(document.querySelector('[data-sec="hours"]'), '[data-sec="hours"] .chart-wrap', '#pane-temp .chart-wrap');

/* ----- Tagesansicht „Verlauf“: Tagesspalten mit durchgehender Kurve ----- */
function renderStrip(d, todayStr){
  const start = Math.max(0, d.days.indexOf(todayStr));
  const list = [];
  for(let j = start; j < d.days.length; j++){ const s = dayStats(d, j); if(s.n) list.push({date: d.days[j], j, s}); }
  if(!list.length){ $('daysStrip').innerHTML = ''; return; }
  const colW = 108, perH = colW / 24;
  const iA = d.times.findIndex(t => t.startsWith(list[0].date));
  const iB = d.times.length - 1 - [...d.times].reverse().findIndex(t => t.startsWith(list[list.length - 1].date));
  const HS = [];
  for(let i = iA; i <= iB; i++) HS.push(hourStats(d, i));
  const hsAt = i => HS[i - iA];
  const codesIn = (from, to) => { const c = []; for(let i = Math.max(from, iA); i <= Math.min(to, iB); i++){ const v = hsAt(i)?.code; if(v != null) c.push(v); } return c; };
  const open = null;
  const cols = list.map(({date, j, s}) => {
    const i0d = d.times.findIndex(t => t.startsWith(date));
    const dayC = modeCode(codesIn(i0d + 6, i0d + 17)) ?? s.code;
    const nightC = modeCode(codesIn(i0d + 18, i0d + 29));
    const dp = useEns(d) ? d.ens.dprob[j] : null;
    const share = dp != null ? dp : (s.pN ? s.wetN / s.pN : 0);
    const name = date === todayStr ? 'Heute' : `${WD[dateOf(date).getDay()]} ${dateOf(date).getDate()}.`;
    const uv = d.uv?.dmax[j];
    return `<button class="scol${open === date ? ' on' : ''}${j - start >= TREND_AT ? ' trend' : ''}" data-day="${date}" aria-expanded="${open === date}" style="width:${colW}px">
      <span class="sname">${name}</span>
      <span class="sicons"><span>${iconSVG(dayC, true)}</span><span>${nightC != null ? iconSVG(nightC, false) : ''}</span></span>
      <span class="stemp">${r0(s.max)}° <i>|</i> ${r0(s.min)}°</span>
      <span class="sprob">${DROP}${Math.round(share * 100)} %</span>
      <span class="smm">${s.p != null && s.p >= 0.1 ? fmt1(s.p) + ' mm' : ''}</span>
      <span class="suv">${uv != null ? `<i style="background:${uvCat(uv).c}"></i>UV ${uvCat(uv).n}` : ''}</span>
    </button>`;
  }).join('');
  // Kurve über alle Tage
  const W = colW * list.length, H = 114, yTop = 14, yBot = 104;
  const ts = HS.map(h => h.t).filter(v => v != null);
  let lo = Math.min(...ts), hi = Math.max(...ts);
  if(!isFinite(lo)){ lo = 0; hi = 10; }
  if(hi - lo < 6){ const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
  const x = i => (i - iA + .5) * perH;
  const yT = v => yBot - (v - lo) / (hi - lo) * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  HS.forEach((h, k) => { if(!h.day) o += `<rect x="${k * perH}" y="0" width="${perH + .3}" height="${H}" fill="var(--night)"/>`; });
  // Hilfslinien bei runden Temperaturen; die Beschriftung steht links fest (siehe saxis unten)
  const g = hi - lo > 24 ? 10 : hi - lo > 10 ? 5 : 2, ticks = [];
  for(let v = Math.ceil(lo / g) * g; v <= hi; v += g) ticks.push(v);
  ticks.forEach(v => o += `<line x1="0" y1="${yT(v)}" x2="${W}" y2="${yT(v)}" stroke="${line}" ${v === 0 ? 'stroke-width="1.4"' : 'stroke-dasharray="4 5"'}/>`);
  for(let c = 1; c < list.length; c++) o += `<line x1="${c * colW}" y1="0" x2="${c * colW}" y2="${H}" stroke="${line}"/>`;
  // Temperatur
  let path = '', pen = false;
  HS.forEach((h, k) => { if(h.t != null){ path += (pen ? ' L' : ' M') + `${x(iA + k).toFixed(1)},${yT(h.t).toFixed(1)}`; pen = true; } else pen = false; });
  o += `<path d="${path}" fill="none" stroke="var(--temp)" stroke-width="2.4" stroke-linejoin="round"/>`;
  // Tageshöchst- und Tiefstwert als Kreis
  list.forEach(({date}) => {
    const idx = []; d.times.forEach((t, i) => { if(t.startsWith(date) && i >= iA && i <= iB && hsAt(i).t != null) idx.push(i); });
    if(!idx.length) return;
    const iMax = idx.reduce((a, b) => hsAt(b).t > hsAt(a).t ? b : a), iMin = idx.reduce((a, b) => hsAt(b).t < hsAt(a).t ? b : a);
    [iMax, iMin].forEach(i => o += `<circle cx="${x(i)}" cy="${yT(hsAt(i).t)}" r="4" fill="var(--card)" stroke="var(--temp)" stroke-width="2"/>`);
  });
  // Jetzt
  const iNow = d._i0;
  if(iNow >= iA && iNow <= iB) o += `<line x1="${x(iNow)}" y1="0" x2="${x(iNow)}" y2="${H}" stroke="currentColor" stroke-width="1.5" opacity=".5"/>`;
  const el = $('daysStrip');
  const prev = el.querySelector('.strip')?.scrollLeft || 0;
  const openItem = list.find(x => x.date === open);
  const axis = `<div class="saxis" aria-hidden="true">${ticks.map(v => `<span style="top:${yT(v).toFixed(1)}px">${v}°</span>`).join('')}</div>`;
  el.innerHTML = `<div class="strip scroll"><div class="sin" style="width:${W}px"><div class="scols">${cols}</div>${axis}
    <svg class="schart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperaturverlauf der nächsten Tage">${o}</svg></div></div>
    ${openItem ? dayDetail(d, openItem.j, openItem.s) : ''}`;
  el.querySelector('.strip').scrollLeft = prev;
  el.querySelector('.schart')._pbase = iA;
  setProbe(el.querySelector('.schart'), HS.map((_, k) => x(iA + k)), k => { const h = HS[k], t = d.times[iA + k], pr = rainP(d, iA + k, h);
    return {t: tWhen(t), rows: [['Temperatur', h.t != null ? r0(h.t) + '°' : '–', 'var(--temp)'], ['Wetter', h.code != null ? cond(h.code).t : '–'], ['Regen', `${pr != null ? Math.round(pr * 100) + ' %' : '–'}${(h.p ?? 0) >= .05 ? ' · ' + fmt1(h.p) + ' mm' : ''}`, 'var(--rain)']]}; });
}

function dayDetail(d, j, s){
  const rows = d.models.map((id, mi) => {
    const m = MODELS.find(z => z.id === id);
    if(s.perMax[mi] == null) return '';
    return `<tr><td><span class="dot" style="background:${m.c}"></span>${esc(m.name)}</td><td>${r0(s.perMin[mi])}°</td><td>${r0(s.perMax[mi])}°</td><td>${fmt1(s.perP[mi])}</td><td>${esc(cond(s.perCode[mi]).t)}</td></tr>`;
  }).join('');
  const sr = s.sunrise ? s.sunrise.slice(11, 16) : '–', ss = s.sunset ? s.sunset.slice(11, 16) : '–';
  const sun = s.sun != null ? `${fmt1(s.sun / 3600)} h Sonne · ` : '';
  const uv = d.uv?.dmax[j], uvTxt = uv != null ? ` · UV-Index bis ${uvCat(uv).n} (${uvCat(uv).t})` : '';
  const few = s.n <= 2 && d.models.length > 2 ? `<p class="hint" style="margin:0 0 6px">Nur noch ${s.n === 1 ? 'ein Modell rechnet' : 'zwei Modelle rechnen'} so weit: Tendenz, keine verlässliche Vorhersage.</p>` : '';
  return `<div class="ddetail"><p class="hint" style="margin:0 0 6px">${dayShort(d.days[j])} · ${esc(cond(s.code).t)} · ${sun}Sonne ${sr}–${ss} Uhr · Böen bis ${r0(s.gust)} km/h${uvTxt}</p>${few}
    <div class="scroll"><table><thead><tr><th>Modell</th><th>Min</th><th>Max</th><th>mm</th><th>Wetter</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function tCol(t){
  // Farbskala Temperatur: kalt blau → warm orange/rot
  const stops = [[-15,'#6a5acd'],[-5,'#4a90e2'],[0,'#5ec8e5'],[8,'#7fd18b'],[15,'#f5d04c'],[22,'#ff9a3c'],[30,'#e8463a']];
  if(t == null) return '#999';
  for(let i = 1; i < stops.length; i++) if(t <= stops[i][0]) return stops[i - 1][1];
  return stops[stops.length - 1][1];
}

/* ----- Einigkeit der Modelle ----- */
function renderAgree(d, todayStr){
  const start = Math.max(0, d.days.indexOf(todayStr));
  const rows = [];
  for(let j = start; j < Math.min(d.days.length, start + DAYS); j++){
    const s = dayStats(d, j);
    if(s.n < 2) continue;

    const spread = s.maxHi - s.maxLo;
    const rainAgree = s.pN ? Math.max(s.wetN, s.pN - s.wetN) / s.pN : 1;
    // Einigkeit: 100 % bei 0 Grad Spanne & einhelliger Regenaussage
    const score = Math.max(0, Math.min(1, (1 - spread / 8) * .6 + rainAgree * .4));
    const col = score > .7 ? '#2eaf6a' : score > .45 ? '#f0b429' : '#e5533d';
    const label = score > .7 ? 'hoch' : score > .45 ? 'mittel' : 'gering';
    rows.push(`<div class="arow"><b>${dayName(d.days[j], todayStr)}</b><div class="abar"><i style="width:${(score * 100).toFixed(0)}%;background:${col}"></i></div><span>${label} ±${Math.round(spread / 2)}°</span></div>`);
  }
  if(!rows.length){ $('agree').innerHTML = '<p class="hint">Für den Vergleich mindestens zwei Modelle auswählen.</p>'; return; }
  $('agree').innerHTML = rows.join('') + `<p class="hint">Bewertet, wie weit die Höchstwerte der ${d.models.length} Modelle auseinanderliegen und ob sie sich einig sind, ob es regnet. Je weiter in der Zukunft, desto größer meist die Streuung.</p>`;
}

/* ================= Orte ================= */
function renderFavs(){
  const g = `<li><button class="pick${cur === -1 ? ' cur' : ''}" data-i="-1">Aktueller Ort<small>${gpsLoc ? esc(gpsLoc.name) + ' · per GPS' : 'per GPS bestimmen'}</small></button></li>`;
  $('favList').innerHTML = g + favs.map((f, i) => `<li>
    <button class="pick${i === cur ? ' cur' : ''}" data-i="${i}">${esc(f.name)}<small>${esc(f.sub || '')}</small></button>
    ${favs.length > 1 ? `<button class="del" data-del="${i}" aria-label="${esc(f.name)} entfernen">✕</button>` : ''}
  </li>`).join('');
}
function selectLoc(i){
  cur = i; store.set('wx.cur', cur);
  $('locDlg').close();
  if(cur >= 0) $('locName').textContent = favs[cur].name;
  load(cur === -1);
}
function addLoc(loc){
  const ex = favs.findIndex(f => Math.abs(f.lat - loc.lat) < .01 && Math.abs(f.lon - loc.lon) < .01);
  if(ex >= 0) return selectLoc(ex);
  favs.push(loc); store.set('wx.favs', favs);
  selectLoc(favs.length - 1);
}
let searchTimer = 0, lastResults = [];
async function search(q){
  if(q.trim().length < 2){ $('results').innerHTML = ''; return; }
  try{
    const u = new URL('https://geocoding-api.open-meteo.com/v1/search');
    u.search = new URLSearchParams({name: q.trim(), count: 8, language: 'de', format: 'json'});
    const r = await fetch(u); const j = await r.json();
    lastResults = j.results || [];
    $('results').innerHTML = lastResults.length ? lastResults.map((x, i) => `<li><button data-r="${i}">${esc(x.name)}<small>${esc([x.admin2, x.admin1, x.country].filter(Boolean).join(', '))}</small></button></li>`).join('') : '<li><span class="hint">Nichts gefunden.</span></li>';
  }catch{ $('results').innerHTML = '<li><span class="hint">Suche nicht möglich (offline?).</span></li>'; }
}

/* ================= Wetterdienste erklärt ================= */
const CONCEPTS = [
  ['Rohmodell', 'Ein Computerprogramm, das die Atmosphäre in ein Gitter aus Punkten zerlegt und mit physikalischen Gleichungen in die Zukunft rechnet. Die Gitterweite (z. B. 2 km) sagt, wie fein das Modell hinschaut: Je feiner, desto besser werden Berge, Gewitter und Föhn erfasst, desto kürzer reicht aber meist die Vorhersage.'],
  ['Ensemble', 'Dasselbe Modell wird viele Male gerechnet, jedes Mal mit leicht veränderten Startwerten. Liegen die Läufe eng beieinander, ist die Lage sicher; streuen sie stark, ist sie unsicher. Die Regenwahrscheinlichkeit in dieser App ist der Anteil der Läufe (DWD ICON-EPS und ECMWF-Ensemble, zusammen rund 90), die in der Stunde mindestens 0,1 mm berechnen.'],
  ['MOS / MOSMIX', 'Model Output Statistics: Rohmodelle werden mit jahrelangen Messreihen einer Station verglichen und statistisch korrigiert, z. B. weil ein Modell an einem Ort nachts regelmäßig zu warm ist. MOSMIX ist diese Stationsvorhersage des Deutschen Wetterdienstes. Kommerzielle Anbieter wie Weather Channel, Foreca oder Kachelmann arbeiten nach demselben Prinzip.'],
  ['Gewichtetes Mittel', 'Statt alle Quellen gleich zu zählen, zählen bessere mehr: in den ersten 48 Stunden die fein aufgelösten Regionalmodelle und MOSMIX, danach ECMWF. NOAA GFS zählt nur halb. Abschaltbar in den Einstellungen.'],
  ['Radar und Nowcasting', 'Ein Wetterradar sendet Mikrowellen aus und misst, wie stark Regentropfen, Schnee oder Hagel sie zurückwerfen. Der DWD betreibt 17 Radare und setzt daraus alle 5 Minuten ein Deutschlandbild zusammen. Das ist eine Messung, keine Vorhersage. Nowcasting schiebt dieses Regenfeld mit seiner Zugrichtung für bis zu 2 Stunden weiter. Das ist für die nächste Stunde oft genauer als jedes Modell, erfasst aber keine Schauer, die erst neu entstehen.'],
  ['Satellitenbild', 'Der europäische Wettersatellit Meteosat steht in 36 000 km Höhe über dem Äquator und fotografiert Europa alle 15 Minuten. Tagsüber sieht man die Wolken ähnlich wie mit dem Auge, nachts im Infrarot: Dabei erscheinen kalte, hohe Wolkenobergrenzen hell, tiefer Nebel ist kaum zu sehen.'],
  ['Spanne und Einigkeit', 'Die helle Fläche in der Temperaturgrafik reicht vom kältesten bis zum wärmsten Modell. Je breiter, desto unsicherer. Der Abschnitt „Wie einig sind sich die Modelle?“ fasst das pro Tag zusammen.']
];
const SRC_MAP = [
  ['Temperatur, gefühlte Temperatur', 'Gewichtetes Mittel der eingeschalteten Modelle; die Spanne zeigt kältestes und wärmstes Modell.'],
  ['Niederschlagsmenge', 'Gewichtetes Mittel der Modelle je Stunde; der Strich über dem Balken ist das Modell mit der größten Menge.'],
  ['Regenwahrscheinlichkeit', 'Anteil der Ensemble-Läufe von DWD ICON-EPS und ECMWF-Ensemble mit mindestens 0,1 mm in der Stunde. Sind nicht alle Modelle gewählt: Anteil der gewählten Modelle. Zusätzlich die eigene Wahrscheinlichkeit von DWD MOSMIX.'],
  ['Regen in den nächsten 2 Stunden', 'Viertelstundenwerte von Open-Meteo (in Mitteleuropa vor allem DWD ICON-D2).'],
  ['Bewölkung', 'Gesamtbewölkung (Anteil des Himmels mit Wolken) je Modell, gewichtet gemittelt; die helle Fläche ist die Spanne der Modelle.'],
  ['Sonnenscheindauer', 'Minuten Sonnenschein je Stunde je Modell, gewichtet gemittelt; bei MOSMIX statistisch für die Station vorhergesagt. Sonnenauf- und -untergang astronomisch berechnet.'],
  ['Wind und Böen', 'Mittelwind und Richtung als gewichtetes Mittel, Böen als Median der Modelle.'],
  ['UV-Index', 'Copernicus-Atmosphärendienst CAMS (5 Tage), danach NOAA GFS.'],
  ['Warnungen', 'Amtliche Warnungen des Deutschen Wetterdienstes je Gemeinde.'],
  ['Radar, Satellit, Blitze, Modellkarten', 'GeoServer des Deutschen Wetterdienstes.'],
  ['Pollenflug', 'Pollenflug-Gefahrenindex des DWD; außerhalb Deutschlands CAMS.'],
  ['Rückblick', 'Reanalyse ERA5/ERA5-Land von Copernicus und Analysen des ECMWF; Trefferquote mit Messwerten von DWD-Stationen.']
];
const DETAILS = {
  dwd_mosmix:               {who: 'Deutscher Wetterdienst (Offenbach)', grid: 'Punktvorhersage für rund 5.400 Stationen, dicht in Deutschland', range: '10 Tage', pro: 'Statistisch an Messwerten korrigiert, besonders gut bei Temperatur und Tageshöchst- und Tiefstwerten. Eigene Regenwahrscheinlichkeit.', con: 'Gilt für den Standort der Station, nicht genau für deinen Ort. Niederschlag eher geglättet, einzelne Gewitter schwer zu treffen.', how: 'Über den freien Dienst Bright Sky'},
  dwd_icon_seamless:        {who: 'Deutscher Wetterdienst', grid: 'ICON-D2 2 km (bis 2 Tage), ICON-EU 7 km (bis 5 Tage), danach ICON global 13 km', range: 'ca. 7 Tage', pro: 'Für Deutschland optimiert, sehr fein in den ersten 48 Stunden, ICON-D2 wird alle 3 Stunden neu gerechnet und nutzt Radardaten.', con: 'Nach 2 Tagen gröber; mittelfristig etwas schwächer als ECMWF.', how: 'Open-Meteo (Open Data des DWD)'},
  ecmwf_ifs:                {who: 'Europäisches Zentrum für mittelfristige Wettervorhersage (Reading/Bonn)', grid: '9 km, weltweit', range: 'bis 10–15 Tage', pro: 'Seit Jahren das beste Globalmodell; 2025 der größte Sprung in der Vorhersagegüte seit über zehn Jahren.', con: 'Für lokale Effekte wie Föhn, Nebel oder einzelne Gewitter zu grob.', how: 'Open-Meteo (ECMWF Open Data)'},
  meteoswiss_icon_seamless: {who: 'MeteoSwiss (Bundesamt für Meteorologie, Schweiz)', grid: 'ICON-CH1 1 km (ca. 33 Stunden), ICON-CH2 2 km (ca. 5 Tage)', range: 'ca. 5 Tage', pro: 'Feinstes Modell in der App, auf den Alpenraum zugeschnitten: stark bei Föhn, Alpengewittern und Inversionen.', con: 'Gebiet endet nördlich etwa in Süddeutschland, außerhalb keine Werte. Kurze Reichweite.', how: 'Open-Meteo (Open Data von MeteoSwiss)'},
  geosphere_seamless:       {who: 'GeoSphere Austria (früher ZAMG, Wien)', grid: 'AROME 2,5 km für Österreich und Umgebung, danach ECMWF', range: 'ca. 2,5 Tage fein, dann ECMWF', pro: 'Gut bei Alpennähe, Föhn und Gewittern im Voralpenland.', con: 'Fein nur kurzfristig; danach im Grunde ECMWF.', how: 'Open-Meteo (Open Data von GeoSphere)'},
  meteofrance_seamless:     {who: 'Météo-France', grid: 'AROME 1,3 km (Frankreich und Ränder), ARPEGE Europa ca. 11 km', range: 'ca. 4 Tage', pro: 'Gutes Kurzfristmodell, unabhängige Zweitmeinung zu den deutschen Modellen.', con: 'Bayern liegt am Rand des feinen AROME-Gebiets; meist rechnet hier das gröbere ARPEGE.', how: 'Open-Meteo (Open Data von Météo-France)'},
  ukmo_seamless:            {who: 'UK Met Office (Exeter)', grid: '10 km, weltweit', range: 'ca. 7 Tage', pro: 'In internationalen Vergleichen meist zweitbestes Globalmodell.', con: 'Global eher grob, wenig Alpendetails.', how: 'Open-Meteo (Open Data des Met Office)'},
  ncep_gfs_seamless:        {who: 'NOAA / National Weather Service (USA)', grid: 'ca. 13 km, weltweit', range: '16 Tage', pro: 'Lange Reichweite, frei verfügbar seit jeher, oft in Apps verwendet.', con: 'Für Mitteleuropa meist das schwächste der großen Modelle; deshalb nur halbes Gewicht und standardmäßig aus.', how: 'Open-Meteo (gemeinfrei)'},
  knmi_seamless:            {who: 'KNMI (Wetterdienst der Niederlande)', grid: 'Harmonie-AROME Europa ca. 5,5 km, danach ECMWF', range: 'ca. 2,5 Tage fein, dann ECMWF', pro: 'Feines Regionalmodell für Westeuropa.', con: 'Für Südbayern kein Vorteil gegenüber den Alpenmodellen.', how: 'Open-Meteo (Open Data des KNMI)'},
  cmc_gem_seamless:         {who: 'Environment Canada', grid: 'ca. 15 km, weltweit', range: 'ca. 10 Tage', pro: 'Unabhängige Zusatzmeinung für die mittlere Frist.', con: 'In Europa Mittelfeld.', how: 'Open-Meteo (Open Government Licence Kanada)'}
};
const RANK_SHORT = ['meteoswiss_icon_seamless', 'dwd_icon_seamless', 'dwd_mosmix', 'geosphere_seamless', 'ecmwf_ifs', 'meteofrance_seamless', 'ukmo_seamless', 'knmi_seamless', 'cmc_gem_seamless', 'ncep_gfs_seamless'];
const RANK_LONG  = ['ecmwf_ifs', 'dwd_mosmix', 'ukmo_seamless', 'dwd_icon_seamless', 'meteofrance_seamless', 'cmc_gem_seamless', 'ncep_gfs_seamless'];
const COMMERCIAL = [
  {n: 'The Weather Channel (The Weather Company)', q: 'Laut ForecastWatch seit Jahren der genaueste Anbieter weltweit. Den Bericht hat das Unternehmen allerdings selbst in Auftrag gegeben.', i: 'Nicht eingebunden: Die Daten-API ist kostenpflichtig und richtet sich an Firmen.', l: [['ForecastWatch 2021–2024', 'https://forecastwatch.com/news/new-report-global-and-regional-weather-forecast-accuracy-overview-2021-2024/'], ['Preise', 'https://www.weathercompany.com/weather-data-apis/weather-data-apis-packages-pricing/']]},
  {n: 'Foreca (Finnland)', q: 'Laut ForecastWatch unter den besten drei weltweit, besonders stark beim Niederschlag in Europa.', i: 'Nicht eingebunden: nur 30 Tage kostenlos testbar, danach kostenpflichtig.', l: [['ForecastWatch 2024', 'https://forecastwatch.com/2025/07/31/new-report-analysis-of-2024-one-to-five-day-out-forecasts/'], ['Foreca API', 'https://corporate.foreca.com/en/weather-data']]},
  {n: 'AccuWeather', q: 'Wirbt mit ForecastWatch-Ergebnissen, vor allem bei der Regenwahrscheinlichkeit. Das sind eigene Werbeaussagen.', i: 'Nicht eingebunden: Die Gratisstufe ist sehr knapp und wird laut Nutzerberichten zurückgefahren (nicht offiziell bestätigt).', l: [['AccuWeather APIs', 'https://developer.accuweather.com/documentation/overview']]},
  {n: 'Apple Wetter (WeatherKit)', q: 'Keine unabhängigen Vergleichszahlen gefunden; im Alltag solide, ähnlich anderen nachbearbeiteten Diensten (Einschätzung).', i: 'Möglich, aber nicht eingebunden: setzt das Apple Developer Program voraus (laut Trainingswissen 99 € pro Jahr) und einen kleinen Server, der jede Abfrage signiert. 500.000 Abfragen pro Monat inklusive.', l: [['WeatherKit', 'https://developer.apple.com/weatherkit/get-started/']]},
  {n: 'Microsoft (MSN Wetter)', q: 'In einer ForecastWatch-Auswertung der 1- bis 5-Tage-Vorhersagen für 2024 auf Platz 1 weltweit.', i: 'Nicht eingebunden: keine freie Schnittstelle für Privatnutzer bekannt.', l: [['ForecastWatch 2024', 'https://forecastwatch.com/2025/07/31/new-report-analysis-of-2024-one-to-five-day-out-forecasts/']]},
  {n: 'Kachelmannwetter', q: 'Eigenes hochaufgelöstes Modell (Super-HD) plus Nachbearbeitung; in Deutschland geschätzt, unabhängige Vergleichszahlen habe ich nicht gefunden.', i: 'Nicht eingebunden: Die API gibt es nur mit Plus-Abo.', l: [['Kachelmannwetter Plus', 'https://kachelmannwetter.com/de/info/werbung-ausschalten']]}
];
function renderInfo(){
  const nm = id => MODELS.find(m => m.id === id);
  const rank = (list, title, sub) => `<h3>${title}</h3><p class="hint">${sub}</p><ol class="rank">${list.map((id, i) => {
    const m = nm(id); return `<li><span class="rank-n">${i + 1}</span><span class="dot" style="background:${m.c}"></span><span>${esc(m.name)}</span><i style="width:${100 - i * (70 / list.length)}%;background:${m.c}"></i></li>`;
  }).join('')}</ol>`;
  const st = data?.mos?.station;
  $('infoBody').innerHTML = `
    <section><h3>Die wichtigsten Begriffe</h3>${CONCEPTS.map(([t, x]) => `<details class="info-item"><summary>${t}</summary><p>${x}</p></details>`).join('')}</section>
    <section><h3>Welcher Wert woher kommt</h3>
      <dl class="src-map">${SRC_MAP.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${data ? `<p class="hint"><b>Gerade geladen für ${esc(curLoc()?.name || 'diesen Ort')}:</b> ${[...data.models].sort((a, b) => modelRank(a) - modelRank(b)).map(id => esc(MODELS.find(m => m.id === id)?.name || id)).join(', ')}${data.mos?.station ? ` (MOSMIX-Station ${esc(data.mos.station.name)}, ${data.mos.station.dist} km entfernt)` : ''}${data.ens ? `; Regenwahrscheinlichkeit aus ${data.ens.n} Ensemble-Läufen (${(data.ens.src || ENS_MODELS).map(id => ENS_NAME[id] || id).join(', ')})` : ''}${data.failed?.length ? `; nicht erreichbar: ${data.failed.map(esc).join(', ')}` : ''}.</p>` : ''}
      <p class="hint">Abgerufen über Open-Meteo (Modelle, Ensembles, UV, Pollen außerhalb Deutschlands, Rückblick) und Bright Sky (DWD MOSMIX, Warnungen, Stationsmessungen). Die Karten kommen direkt vom DWD.</p></section>
    <section><h3>Die Quellen in dieser App</h3><p class="hint">Alle sind offene Daten staatlicher Wetterdienste und für private Nutzung kostenlos. Tippe auf eine Quelle für Details.</p>
    ${MODELS.map(m => { const d = DETAILS[m.id]; if(!d) return ''; return `<details class="info-item">
      <summary><span class="dot" style="background:${m.c}"></span>${esc(m.name)}<small>${modelOn[m.id] ? 'geladen' : 'aus'} · Gewicht ${wTxt(m.w[0])} / ${wTxt(m.w[1])}</small></summary>
      <dl>
        <dt>Herausgeber</dt><dd>${d.who}</dd>
        <dt>Auflösung</dt><dd>${d.grid}${m.id === 'dwd_mosmix' && st ? `. Für deinen Ort: Station ${esc(st.name)}, ${st.dist} km entfernt` : ''}</dd>
        <dt>Reichweite</dt><dd>${d.range}</dd>
        <dt>Stärken</dt><dd>${d.pro}</dd>
        <dt>Schwächen</dt><dd>${d.con}</dd>
        <dt>Bezug</dt><dd>${d.how}</dd>
      </dl></details>`; }).join('')}</section>
    <section>${rank(RANK_SHORT, 'Zuverlässigkeit: nächste 48 Stunden', 'Hier gewinnen fein aufgelöste Regionalmodelle. Fachliche Einschätzung nach Auflösung und Ausrichtung; eine offizielle Prüfung speziell für Südbayern gibt es nicht.')}
    ${rank(RANK_LONG, 'Zuverlässigkeit: 3 bis 10 Tage', 'Hier zählen Globalmodelle. ECMWF ist laut den Auswertungen klar vorn, die Plätze danach wechseln je nach Kennzahl. Typische Reihenfolge aus den WMO-Vergleichen (Trainingswissen, Stand etwa 2025).')}
    <p class="hint"><a href="https://www.ecmwf.int/en/about/media-centre/news/2026/2025-forecast-evaluation" target="_blank" rel="noopener">ECMWF: Auswertung 2025</a></p></section>
    <section><h3>Amtliche Warnungen</h3>
      <ol class="sev">${Object.values(SEV).map(v => `<li style="background:${v.c};color:${v.ink}"><b>Stufe ${v.n}</b> ${v.t}</li>`).join('')}</ol>
      <p class="hint">Der Deutsche Wetterdienst warnt pro Gemeinde. Die App zeigt die Warnungen über Bright Sky an; für Push-Alarme bei geschlossener App eignet sich die kostenlose DWD-App „WarnWetter“.</p></section>
    <section><h3>Kommerzielle Wetterdienste</h3><p class="hint">Diese Anbieter mischen mehrere Modelle und korrigieren sie mit Messwerten. Fast alle Genauigkeitsstudien stammen von ForecastWatch und werden teils von den Anbietern selbst bezahlt; seriös gesagt liegen Weather Company, Foreca, Microsoft und AccuWeather nah beieinander an der Spitze.</p>
    ${COMMERCIAL.map(c => `<details class="info-item"><summary>${c.n}</summary><p><b>Qualität:</b> ${c.q}</p><p><b>In der App:</b> ${c.i}</p><p class="hint">${c.l.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join(' · ')}</p></details>`).join('')}</section>
    <p class="hint">Stand der Angaben: Dezember 2026. Wo „Trainingswissen“ oder „Einschätzung“ steht, ist die Angabe nicht eigens geprüft.</p>`;
}

/* ================= Einstellungen ================= */
const wTxt = w => String(w).replace('.', ',') + '×';
function renderModels(){
  const n = MODELS.length;
  $('modelList').innerHTML = MODELS.map((m, i) => `<li><label><input type="checkbox" data-m="${m.id}" ${modelOn[m.id] ? 'checked' : ''}><span class="dot" style="background:${m.c}"></span><span>${esc(m.name)}<small>${esc(m.note)}${m.src === 'mosmix' && data?.mos?.station ? ` · Station ${esc(data.mos.station.name)} (${data.mos.station.dist} km)` : ''} · Gewicht ${wTxt(m.w[0])} / ${wTxt(m.w[1])}</small></span></label>
    <span class="ord-btns"><button type="button" data-mup="${i}" aria-label="${esc(m.name)} nach oben" ${i ? '' : 'disabled'}>▲</button><button type="button" data-mdown="${i}" aria-label="${esc(m.name)} nach unten" ${i < n - 1 ? '' : 'disabled'}>▼</button></span></li>`).join('');
}

/* ================= Events ================= */
$('locBtn').addEventListener('click', () => { renderFavs(); $('results').innerHTML = ''; $('search').value = ''; $('locDlg').showModal(); });
const openInfo = () => { renderInfo(); if($('setDlg').open) $('setDlg').close(); $('infoDlg').showModal(); };
$('infoBtn').addEventListener('click', openInfo);
$('infoLink').addEventListener('click', openInfo);
$('infoLink2').addEventListener('click', openInfo);
$('setBtn').addEventListener('click', () => { renderModels(); renderOrder(); $('weighted').checked = weighted; $('setDlg').showModal(); });
$('refreshBtn').addEventListener('click', () => { load(true); refreshMap(); if(view === 'hist') loadHist(true); loadPollen(true); loadExtra(true); loadCompare(true); });
$('showModels').addEventListener('change', () => { store.set('wx.showModels', $('showModels').checked); if(data) render(data); });
$('favList').addEventListener('click', e => {
  const p = e.target.closest('[data-i]'), dl = e.target.closest('[data-del]');
  if(dl){ const i = +dl.dataset.del; favs.splice(i, 1); if(cur >= i && cur > 0) cur--; else if(cur >= favs.length) cur = 0; store.set('wx.favs', favs); store.set('wx.cur', cur); renderFavs(); load(); }
  else if(p) selectLoc(+p.dataset.i);
});
$('search').addEventListener('input', e => { clearTimeout(searchTimer); searchTimer = setTimeout(() => search(e.target.value), 300); });
$('results').addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if(!b) return;
  const x = lastResults[+b.dataset.r];
  addLoc({name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude});
});
$('modelList').addEventListener('click', e => {
  const up = e.target.closest('[data-mup]'), dn = e.target.closest('[data-mdown]'); if(!up && !dn) return;
  const i = +(up ? up.dataset.mup : dn.dataset.mdown), j = up ? i - 1 : i + 1;
  if(j < 0 || j >= MODELS.length) return;
  [MODELS[i], MODELS[j]] = [MODELS[j], MODELS[i]];
  store.set('wx.modelOrder', MODELS.map(m => m.id));
  renderModels(); $('modelList').querySelector(`[data-m${up ? 'up' : 'down'}="${j}"]`)?.focus();
  if(data) render(data);
});
$('modelOrderReset').addEventListener('click', () => { store.set('wx.modelOrder', []); sortModels(MODEL_DEFAULT); renderModels(); if(data) render(data); });
$('modelList').addEventListener('change', e => {
  const id = e.target.dataset.m; if(!id) return;
  modelOn[id] = e.target.checked;
  if(!activeModels().length){ modelOn[id] = true; e.target.checked = true; return; }
  store.set('wx.models', modelOn);
});
/* Design wählen */
const DESIGN_TXT = {'': 'Farbiger Himmel je nach Wetter, hell oder dunkel wie das iPhone.', edel: 'Dunkel mit Elfenbein und Champagner-Gold, klassische Schrift für große Zahlen.', clean: 'Weiß und schlicht, dünne Schrift, Linien statt Kästen.', atmo: 'Der ganze Bildschirm in der Farbe des Himmels, mit Modellfächer: alle Modellkurven der nächsten 24 Stunden.'};
function showDesign(){
  document.querySelectorAll('#designSeg button').forEach(b => b.classList.toggle('on', b.dataset.design === design));
  $('designHint').textContent = DESIGN_TXT[design] || '';
}
$('designSeg').addEventListener('click', e => {
  const b = e.target.closest('[data-design]'); if(!b) return;
  design = b.dataset.design; store.set('wx.design', design);
  window.applyDesign?.(design); showDesign();
  requestAnimationFrame(() => { try{ if(data) render(data); }catch(err){ console.error(err); } });   // Grafiken lesen Farben beim Zeichnen
});
showDesign();
$('weighted').addEventListener('change', e => { weighted = e.target.checked; store.set('wx.weighted', weighted); });
$('setDlg').addEventListener('close', () => load());
function showDayView(v){
  dayView = ['strip', 'rs'].includes(v) ? 'strip' : 'list';
  store.set('wx.dayView', dayView);
  document.querySelectorAll('[data-dview]').forEach(b => { const on = b.dataset.dview === dayView; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('days').toggleAttribute('hidden', dayView !== 'list');
  $('daysStrip').toggleAttribute('hidden', dayView !== 'strip');
  $('daysRS').toggleAttribute('hidden', dayView !== 'strip');
  $('dayHint').textContent = dayView === 'strip'
    ? 'Je Tag: Symbol für Tag und Nacht, Höchst | Tiefst, Regenwahrscheinlichkeit, Menge. Kurve = Temperatur, graue Streifen = Nacht. Darunter je Stunde Niederschlag (Balken, Linie = Wahrscheinlichkeit) und Sonnenschein in Minuten, mit Tagessummen. Alles wischt gemeinsam. Tippe auf einen Tag für Stundenverlauf und Modelle.'
    : 'Tippe auf einen Tag für Stundenverlauf und Modelle.';
  if(data) render(data);
}
$('dayViews').addEventListener('click', e => { const b = e.target.closest('[data-dview]'); if(b) showDayView(b.dataset.dview); });
$('daysStrip').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if(!b || !data) return;
  openDaySheet(b.dataset.day);
});
showDayView(dayView);
$('days').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if(!b || !data) return;
  openDaySheet(b.dataset.day);
});
$('chips').addEventListener('click', e => {
  const b = e.target.closest('[data-chip]'); if(!b || !data) return;
  const id = b.dataset.chip;
  if(id === 'all') sel = null;
  else{
    const all = !sel || data.models.every(m => sel.includes(m));
    if(all) sel = [id];                                  // erster Tipp: nur dieses Modell
    else sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id];   // weitere Tipps: dazunehmen/wegnehmen
    if(!sel.length) sel = null;
  }
  store.set('wx.sel', sel);
  render(data);
});
$('warn').addEventListener('toggle', e => {
  const w = e.target.closest?.('[data-w]'); if(!w) return;
  if(w.open) store.set('wx.openWarn', w.dataset.w);
  else if(store.get('wx.openWarn', null) === w.dataset.w) store.set('wx.openWarn', null);
}, true);
// 48 Stunden: Temperatur steht immer oben, Niederschlag, Wind und UV lassen sich darunter zuschalten
function showAddons(){
  addons = ADDONS.filter(x => addons.includes(x));
  store.set('wx.addons', addons);
  document.querySelectorAll('[data-add]').forEach(b => { const on = addons.includes(b.dataset.add); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  ADDONS.forEach(x => $('pane-' + x).toggleAttribute('hidden', !addons.includes(x)));
  window.syncHours?.();
}
function setAddon(k, on){
  const had = addons.includes(k);
  if(on === had) return;
  addons = on ? [...addons, k] : addons.filter(x => x !== k);
  showAddons();
  if(k === 'rain' && data) render(data);   // Niederschlagsstreifen in der Temperaturgrafik ein- oder ausblenden
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if(b) setAddon(b.dataset.add, !addons.includes(b.dataset.add)); });
showAddons();
// App wieder im Vordergrund (iPhone: aus dem App-Umschalter oder nach dem Entsperren)
let lastWake = 0;
function wake(){
  if(document.visibilityState !== 'visible' || Date.now() - lastWake < 2000) return;
  lastWake = Date.now();
  load();
  loadExtra(); loadPollen();
  if(mapS.at && Date.now() - mapS.at > 5 * 60e3) refreshMap();
}
document.addEventListener('visibilitychange', wake);
addEventListener('pageshow', e => { if(e.persisted) wake(); });
addEventListener('focus', wake);
addEventListener('online', () => { lastWake = 0; wake(); });

/* ================= Karten (DWD-GeoServer, WMS) =================
   WMS (Web Map Service): Der DWD-Server rechnet für einen Kartenausschnitt (BBOX), eine Größe
   und optional eine Zeit (TIME) ein fertiges Bild. Wir holen pro Zeitschritt ein Bild für den
   sichtbaren Ausschnitt und legen es mit Leaflet über eine Grundkarte des BKG.
   Zwei Gruppen: „Aktuell“ (Radar, Satellit, Warnungen, Blitze) und „Vorhersage“ (ICON-Modellkarten).
   Ebenen-Namen ändert der DWD gelegentlich, daher gibt es je Karte mehrere Kandidaten. */
const DWD_WMS = 'https://maps.dwd.de/geoserver/dwd/wms';
const BKG_WMS = 'https://sgx.geodatenzentrum.de/wms_topplus_open';
const LEAFLET = {
  js:  ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',  'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='],
  css: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=']
};
const FC_HOURS = 72;   // so weit reichen die Vorhersagekarten
const MAPS = {
  radar: {
    group: 'now', name: 'Niederschlag', anim: true, step: 5, past: 24, opacity: .85,
    cand: ['dwd:Radar_rv_product_1x1km_ger', 'dwd:Niederschlagsradar', 'dwd:RX-Produkt'],
    fc:   ['dwd:Radar_wn-product_1x1km_ger', 'dwd:WN-Produkt', 'dwd:FX-Produkt'],   // Radar-Vorhersage (Nowcasting) bis 2 Stunden
    hint: 'Radarbild des DWD, alle 5 Minuten neu, für die letzten 2 Stunden. Rechts von „jetzt“ folgt die Radar-Vorhersage des DWD (Nowcasting): das aktuelle Regenfeld wird mit seiner Zugrichtung bis zu 2 Stunden fortgeschrieben. Für längere Zeiträume: Gruppe „Vorhersage“.'
  },
  sat: {
    group: 'now', name: 'Wolken', anim: true, step: 15, past: 12, opacity: .8,
    cand: ['dwd:Satellite_meteosat_1km_euat_rgb_day_hrv_and_night_ir108_3h', 'dwd:Satellite_worldmosaic_3km_world_ir108_3h'],
    hint: 'Satellitenbild (Meteosat) über den DWD: tagsüber ein Echtfarben-ähnliches Bild, nachts das Infrarotbild. Helle Flächen sind Wolken, je heller im Infrarot, desto höher und kälter die Wolkenobergrenze.'
  },
  warn: {
    group: 'now', name: 'Warnungen', anim: false, opacity: .7,
    cand: ['dwd:Warnungen_Gemeinden_vereinigt', 'dwd:Warnungen_Gemeinden', 'dwd:Warnungen_Landkreise'],
    hint: 'Aktuelle amtliche Warnungen des DWD auf Gemeinde-Ebene. Gelb = Stufe 1, Orange = Stufe 2 (markant), Rot = Stufe 3 (Unwetter), Violett = Stufe 4 (extremes Unwetter). Die Details für deinen Ort stehen oben in der Warnbox.'
  },
  lightning: {
    group: 'now', name: 'Blitze', anim: false, opacity: .9,
    cand: ['dwd:NCEW_EU'],
    hint: 'Blitze der letzten Minuten (Blitzortung über den DWD) über dem aktuellen Radarbild. Der DWD stellt Blitze nur für die jüngsten Minuten bereit, daher ohne Zeitleiste.'
  },
  // Vorhersage: Modellkarten des DWD-Wettermodells ICON (EU: ca. 7 km, global: ca. 25 km)
  f_rain: {
    group: 'fc', name: 'Niederschlag', model: 'ICON-EU', step: 1, opacity: .85,
    cand: ['dwd:Icon-eu_reg00625_fd_sl_TOTPREC01H', 'dwd:Icon-eu_reg00625_fd_sl_TOTPREC03H'],
    hint: 'Niederschlag je Stunde aus dem Modell ICON-EU des DWD (Gitter ca. 7 km), bis 3 Tage voraus. Ein Modellbild, keine Messung: Lage und Stärke einzelner Schauer sind unsicher, großräumiger Regen wird gut getroffen.'
  },
  f_rain24: {
    group: 'fc', name: 'Tagessumme', model: 'ICON-EU', step: 6, align: true, opacity: .85,
    cand: ['dwd:Icon-eu_reg00625_fd_sl_TOTPREC24H', 'dwd:Icon_reg025_fd_sl_TOTPREC24H'],
    hint: 'Niederschlagssumme der jeweils letzten 24 Stunden aus ICON-EU. Gut, um zu sehen, wo es über einen ganzen Tag viel regnet oder schneit (Schnee als Wassermenge in mm).'
  },
  f_t2m: {
    group: 'fc', name: 'Temperatur', model: 'ICON', step: 6, align: true, opacity: .65,
    cand: ['dwd:Icon_reg025_fd_sl_T2M'],
    hint: 'Temperatur in 2 m Höhe aus dem globalen ICON (Gitter ca. 25 km). Gut für den großräumigen Überblick (Kaltluft, Warmluft), für Täler und Berge zu grob. Der DWD liefert diese Karte alle 6 Stunden.'
  },
  f_wind: {
    group: 'fc', name: 'Wind', model: 'ICON', step: 6, align: true, opacity: .9,
    cand: ['dwd:Icon_reg025_fd_sl_UV10M'],
    hint: 'Wind in 10 m Höhe aus dem globalen ICON. Zeigt, wo Sturmfelder durchziehen; einzelne Böen vor Ort stehen im Reiter „Wind“ oben.'
  },
  f_pollen: {
    group: 'fc', name: 'Pollen', generic: true, past: 6, opacity: .7, model: 'DWD',
    cand: ['dwd:Pollenflug'],
    hint: 'Pollenflug-Gefahrenindex des DWD nach Regionen (alle Pollenarten zusammen, die stärkste zählt). Einzelne Pollenarten für deinen Ort stehen im Bereich „Pollenflug“. Außerhalb der Pollensaison ist die Karte leer.'
  },
  f_pmsl: {
    group: 'fc', name: 'Luftdruck', model: 'ICON-EU', step: 3, align: true, opacity: 1,
    cand: ['dwd:Icon-eu_reg00625_fd_sl_QFF', 'dwd:Icon_reg025_fd_sl_PMSL'],
    hint: 'Luftdruck auf Meereshöhe als Linien gleichen Drucks (Isobaren). Hochdruck bringt meist ruhiges Wetter, Tiefs Wolken, Regen und Wind. Je enger die Linien, desto stärker der Wind.'
  }
};
const mapS = {
  kind: store.get('wx.map', 'radar'), L: null, map: null, base: null, marker: null,
  ov: null, layer: {}, frames: [], idx: 0, timer: null, gen: 0, loading: null, cache: new Map(),
  fmt: store.get('wx.mapFmt', 'image/png8')   // 8-Bit-PNG: deutlich kleinere Bilder
};
const groupOf = k => MAPS[k]?.group || 'now';

function loadLeaflet(){
  if(window.L) return Promise.resolve(window.L);
  if(mapS.loading) return mapS.loading;
  const css = document.createElement('link');
  Object.assign(css, {rel: 'stylesheet', href: LEAFLET.css[0], integrity: LEAFLET.css[1], crossOrigin: ''});
  document.head.append(css);
  mapS.loading = new Promise((ok, fail) => {
    const s = document.createElement('script');
    Object.assign(s, {src: LEAFLET.js[0], integrity: LEAFLET.js[1], crossOrigin: '', async: true});
    s.onload = () => ok(window.L); s.onerror = () => { mapS.loading = null; fail(new Error('Leaflet')); };
    document.head.append(s);
  });
  return mapS.loading;
}

// URL für ein WMS-Bild des aktuellen Ausschnitts (Web-Mercator, EPSG:3857)
function wmsUrl(layers, time, size, ref){
  const m = mapS.map, L = mapS.L;
  const b = m.getBounds(), p = m.getSize();
  const sw = L.CRS.EPSG3857.project(b.getSouthWest()), ne = L.CRS.EPSG3857.project(b.getNorthEast());
  const k = size ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
  const w = size || Math.min(2048, Math.round(p.x * k)), h = size || Math.min(2048, Math.round(p.y * k));
  const q = new URLSearchParams({service: 'WMS', version: '1.3.0', request: 'GetMap', layers, styles: '',
    crs: 'EPSG:3857', bbox: [sw.x, sw.y, ne.x, ne.y].map(v => v.toFixed(0)).join(','),
    width: w, height: h, format: size ? 'image/png' : mapS.fmt, transparent: 'true'});
  if(time) q.set('time', time);
  if(ref) q.set('dim_reference_time', ref);
  return DWD_WMS + '?' + q;
}
const imgOk = url => new Promise(ok => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = url; });
const isoMin = t => new Date(t).toISOString().slice(0, 16) + ':00.000Z';
const floorStep = (t, step) => Math.floor(t / (step * 60e3)) * step * 60e3;

// Zeitachse (und Modellläufe) aus den Capabilities einer Ebene lesen.
// Braucht CORS beim DWD; klappt das nicht, rechnen wir die Zeitpunkte selbst.
// Ergebnis je Ebene merken (localStorage), damit beim nächsten Öffnen keine Capabilities-Abfrage nötig ist
const metaFly = new Map();
function layerMeta(name, ttlMin = 10){
  const key = 'wx.wms.' + name, c = store.get(key, null);
  if(c && Date.now() - c.at < ttlMin * 60e3) return Promise.resolve(c.m);
  if(metaFly.has(name)) return metaFly.get(name);
  // auch ein Fehlschlag (z. B. CORS) wird gemerkt, dann geht es direkt über Probebilder
  const p = fetchMeta(name).then(m => { store.set(key, {at: m ? Date.now() : Date.now() - Math.max(0, ttlMin - 30) * 60e3, m}); metaFly.delete(name); return m; });
  metaFly.set(name, p);
  return p;
}
async function fetchMeta(name){
  const short = name.split(':')[1];
  try{
    const r = await fetch(`https://maps.dwd.de/geoserver/dwd/${encodeURIComponent(short)}/ows?service=WMS&version=1.3.0&request=GetCapabilities`, {cache: 'no-store'});
    if(!r.ok) return null;
    const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
    const dims = [...xml.getElementsByTagName('Dimension')];
    const dim = n => dims.find(d => d.getAttribute('name')?.toLowerCase() === n)?.textContent || '';
    const times = parseTimeDim(dim('time'), 200);
    const runs = dim('reference_time').split(',').map(s => Date.parse(s.trim())).filter(t => !isNaN(t));
    return times ? {times, runs} : null;
  }catch{ return null; }
}
const layerTimes = async (name, ttl) => (await layerMeta(name, ttl))?.times || null;
// "a,b,c" oder "start/ende/PT5M" (auch gemischt) → Liste von Zeitpunkten (ms)
function parseTimeDim(txt, maxN = 60){
  const out = [];
  for(const part of txt.trim().split(/\s*,\s*/)){
    if(!part) continue;
    const [a, b, per] = part.split('/');
    if(b && per){
      const m = /^PT?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(per);
      const stepMs = m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1e3 : 0;
      const t0 = Date.parse(a), t1 = Date.parse(b);
      if(stepMs > 0 && t1 >= t0){ for(let t = Math.max(t0, t1 - stepMs * maxN); t <= t1; t += stepMs) out.push(t); }
    }else if(!isNaN(Date.parse(a))) out.push(Date.parse(a));
  }
  return out.length ? out : null;
}

// Ebene finden, die der Server kennt (Probebild 64×64)
async function resolveLayer(list, time){
  const key = 'wx.wmsName.' + list[0], c = store.get(key, null);
  if(c && Date.now() - c.at < 864e5 && list.includes(c.name)) return c.name;
  for(const name of list){
    if(await imgOk(wmsUrl(name, time && isoMin(time), 64))){ store.set(key, {at: Date.now(), name}); return name; }
  }
  return null;
}

/* Vorhersagekarten: Modelllauf wählen (6-stündlich, mindestens 5 Stunden alt, damit er vollständig ist)
   und Zeitschritte ab jetzt: erste 24 Stunden im Takt der Ebene, danach alle 3 Stunden. */
function fcFrames(cfg, name, meta){
  const H = 3600e3, now = Date.now();
  const six = (meta?.runs || []).filter(t => t % (6 * H) === 0 && now - t <= 36 * H).sort((a, b) => b - a);
  const run = six.find(t => now - t >= 5 * H) ?? six.at(-1) ?? Math.floor((now - 5 * H) / (6 * H)) * 6 * H;
  const start = Math.floor(now / H) * H, end = start + FC_HOURS * H;
  let cand = meta?.times?.filter(t => t >= start && t <= end && t > run);
  if(!cand?.length){ cand = []; for(let t = start; t <= end; t += (cfg.align ? 1 : cfg.step) * H) if(t > run) cand.push(t); }
  const step = (t) => t - start < 24 * H ? cfg.step : Math.max(3, cfg.step);
  const out = [];
  // align: nur volle UTC-Termine (00/06/12/18 Uhr bzw. alle 3 Stunden), andere lehnt der DWD ab
  if(cfg.align) cand.forEach(t => { if(t % (step(t) * H) === 0) out.push(t); });
  else cand.forEach(t => { if(((t - start) / H) % step(t) === 0 || !out.length) out.push(t); });
  return {run, times: out};
}
async function findForecastLayer(cfg){
  for(const name of cfg.cand){
    const meta = await layerMeta(name, 30);
    const {run, times} = fcFrames(cfg, name, meta);
    // Capabilities bekannt = Ebene existiert: kein Probebild nötig
    if(meta && times.length) return {name, run: meta.runs?.length ? run : null, times};
    if(times.length && await imgOk(wmsUrl(name, isoMin(times[0]), 64, isoMin(run)))) return {name, run, times};
    // ohne Modelllauf-Angabe versuchen (der Server nimmt dann seinen Standardlauf)
    if(times.length && await imgOk(wmsUrl(name, isoMin(times[0]), 64))) return {name, run: null, times};
  }
  return null;
}

async function setupKind(kind){
  const cfg = MAPS[kind], gen = ++mapS.gen;
  stopAnim();
  mapMsg('Lade Karte vom DWD …');
  mapS.frames = [];
  let frames = [];
  if(cfg.group === 'fc' && !cfg.generic){
    const lay = mapS.layer[kind] ?? (mapS.layer[kind] = await findForecastLayer(cfg) || false);
    if(gen !== mapS.gen) return;
    if(!lay) return mapFail();
    frames = lay.times.map(t => ({layers: lay.name, time: t, ref: lay.run, fc: true, model: cfg.model}));
  }else if(kind === 'radar' || kind === 'lightning'){
    if(kind === 'radar' && mapS.layer.fc === undefined) MAPS.radar.fc.slice(0, 1).forEach(n => layerMeta(n, 4));   // parallel vorab holen
    const rad = mapS.layer.radar || await findRadar();
    if(gen !== mapS.gen) return;
    if(!rad){ return mapFail(); }
    if(kind === 'lightning'){
      const lay = mapS.layer.lightning ?? (mapS.layer.lightning = await resolveLayer(cfg.cand) || '');
      if(gen !== mapS.gen) return;
      frames = [{layers: lay ? rad.name + ',' + lay : rad.name, time: rad.times.at(-1)}];
      if(!lay) mapMsg('Blitz-Ebene nicht erreichbar, zeige nur das Radar.', true);
    }else{
      frames = rad.times.map(t => ({layers: rad.name, time: t}));
      const nowFr = fc => fc.times.map(t => ({layers: fc.name, time: t, fc: true, model: 'Radar-Vorhersage'}));
      if(mapS.layer.fc) frames.push(...nowFr(mapS.layer.fc));
      else if(mapS.layer.fc === undefined){
        // Radar sofort zeigen, die Radar-Vorhersage kommt dazu, sobald sie da ist
        findNowcast(rad.times.at(-1)).then(fc => {
          mapS.layer.fc = fc || false;
          if(!fc || gen !== mapS.gen) return;
          mapS.frames.push(...nowFr(fc));
          buildTimeline(true);
          $('mapTime').value = mapS.idx;
          preload(mapS.idx + 1, 4);
        });
      }
    }
  }else{
    let lay = mapS.layer[kind];
    if(lay === undefined){
      const ttl = cfg.group === 'fc' ? 180 : 10;
      let ts0 = null;
      if(cfg.anim || cfg.generic) for(const n of cfg.cand){ ts0 = await layerTimes(n, ttl); if(ts0){ lay = n; break; } }
      lay = mapS.layer[kind] = lay || await resolveLayer(cfg.cand) || null;
      if(lay && (cfg.anim || cfg.generic)){
        const ts = ts0 || await layerTimes(lay, ttl);
        mapS.layer[kind + 'T'] = ts ? (cfg.group === 'fc' ? ts : ts.slice(-(cfg.past + 1))) : null;
      }
    }
    if(gen !== mapS.gen) return;
    if(!lay) return mapFail();
    let ts = mapS.layer[kind + 'T'];
    // Vorhersage-Ebenen ohne Modelllauf (Pollen): ab heute, sonst das jüngste Bild
    if(ts && cfg.group === 'fc'){ const t0 = new Date().setHours(0, 0, 0, 0); ts = ts.filter(t => t >= t0).length ? ts.filter(t => t >= t0) : ts.slice(-1); }
    frames = ts ? ts.map(t => ({layers: lay, time: t, fc: cfg.group === 'fc', model: cfg.model})) : [{layers: lay, time: null}];
  }
  mapS.frames = frames; mapS.at = Date.now();
  mapS.idx = cfg.group === 'fc' ? 0 : frames.reduce((best, f, i) => f.fc ? best : i, 0);   // jüngstes gemessenes Bild
  mapS.ov.setOpacity(cfg.opacity);
  const run = frames[0]?.ref;
  $('mapHint').textContent = cfg.hint + (run ? ` Modelllauf: ${BERLIN.format(run)} Uhr.` : '');
  renderLegend2(frames[0]?.layers.split(',')[0]);
  buildTimeline();
  showFrame(mapS.idx);
  preload(mapS.idx + 1, 6); preload(Math.max(0, mapS.idx - 6), 6);
  if(!$('mapMsg').classList.contains('soft')) mapMsg('');
}

async function findRadar(){
  const cfg = MAPS.radar;
  for(const name of cfg.cand){
    let times = await layerTimes(name, 4);
    if(times){
      times = times.slice(-(cfg.past + 1));
      return (mapS.layer.radar = {name, times});
    }
    // ohne Capabilities: jüngsten 5-Minuten-Termin suchen (Daten kommen mit ein paar Minuten Verzug)
    let t = floorStep(Date.now(), cfg.step) - cfg.step * 60e3;
    for(let k = 0; k < 3; k++, t -= cfg.step * 60e3){
      if(await imgOk(wmsUrl(name, isoMin(t), 64))){
        times = Array.from({length: cfg.past + 1}, (_, i) => t - (cfg.past - i) * cfg.step * 60e3);
        return (mapS.layer.radar = {name, times});
      }
    }
  }
  return null;
}
async function findNowcast(last){
  for(const name of MAPS.radar.fc){
    let times = await layerTimes(name, 4);
    if(times){ times = times.filter(t => t > last).slice(0, 24); if(times.length) return {name, times}; continue; }
    times = Array.from({length: 24}, (_, i) => last + (i + 1) * 5 * 60e3);
    if(await imgOk(wmsUrl(name, isoMin(times[0]), 64))) return {name, times};
  }
  return null;
}

function frameUrl(f){ return wmsUrl(f.layers, f.time && isoMin(f.time), 0, f.ref && isoMin(f.ref)); }
// Bilder im Hintergrund laden; die Animation wartet, bis das nächste Bild da ist
function loadFrame(i){
  const f = mapS.frames[i]; if(!f) return Promise.resolve(false);
  const u = frameUrl(f);
  if(!mapS.cache.has(u)){
    const e = {done: false, p: null};
    e.p = imgOk(u).then(ok => { e.done = true; updateLoad(); return ok; });
    mapS.cache.set(u, e);
  }
  return mapS.cache.get(u).p;
}
const frameReady = i => { const f = mapS.frames[i]; return !f || !!mapS.cache.get(frameUrl(f))?.done; };
function preload(from, n){
  for(let i = from; i < Math.min(mapS.frames.length, from + n); i++) loadFrame(i);
}
// alle Bilder laden, höchstens 4 gleichzeitig
async function preloadAll(){
  const gen = mapS.gen, n = mapS.frames.length;
  const s0 = mapS.idx; let next = s0;
  const worker = async () => { while(gen === mapS.gen){ const i = next++; if(i >= s0 + n) return; await loadFrame(i % n); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
function updateLoad(){
  const n = mapS.frames.length; if(n < 2){ $('mapLoad').textContent = ''; return; }
  const done = mapS.frames.filter((_, i) => frameReady(i)).length;
  $('mapLoad').textContent = mapS.timer && done < n ? `lädt ${done}/${n}` : '';
}
function showFrame(i){
  const f = mapS.frames[i]; if(!f) return;
  mapS.idx = i;
  mapS.ov.setBounds(mapS.map.getBounds());
  mapS.ov.setUrl(frameUrl(f));
  loadFrame(i);
  $('mapTime').value = i;
  $('mapStamp').textContent = f.time ? BERLIN.format(f.time) : 'aktuell';
  $('mapKind').textContent = !f.time ? '' : f.fc ? (f.model === 'Radar-Vorhersage' ? 'Vorhersage' : f.model) : mapS.kind === 'radar' ? 'Radar' : 'Bild';
  $('mapStamp').classList.toggle('fc', !!f.fc); $('mapKind').classList.toggle('fc', !!f.fc);
}
function buildTimeline(keep){
  const n = mapS.frames.length, bar = $('mapBar');
  bar.hidden = n < 2;
  $('mapTime').max = Math.max(0, n - 1);
  const rel = (t, ref) => { const h = Math.round((t - ref) / 36e5 * 10) / 10; return (h > 0 ? '+' : h < 0 ? '−' : '') + fmt1(Math.abs(h)).replace(',0', '') + ' Std.'; };
  if(n < 2) return stopAnim();
  if(groupOf(mapS.kind) === 'fc'){
    // Modellkarten: Zeitleiste von jetzt bis +72 Std., Tagesgrenzen als Wochentag
    bar.style.setProperty('--fc', '0%');
    $('mapFrom').textContent = 'jetzt';
    $('mapNow').textContent = '';
    $('mapTo').textContent = '+' + Math.round((mapS.frames[n - 1].time - Date.now()) / 36e5) + ' Std.';
  }else{
    const fc0 = mapS.frames.findIndex(f => f.fc);
    const last = fc0 < 0 ? n - 1 : fc0 - 1;   // jüngstes Messbild
    bar.style.setProperty('--fc', (last / Math.max(1, n - 1) * 100).toFixed(1) + '%');
    const t0 = mapS.frames[0]?.time, t1 = mapS.frames[n - 1]?.time, tl = mapS.frames[last]?.time;
    $('mapFrom').textContent = t0 ? rel(t0, tl) : '';
    $('mapTo').textContent = fc0 >= 0 && t1 ? rel(t1, tl) : '';
    $('mapNow').textContent = fc0 < 0 ? 'zuletzt' : 'jetzt';
  }
  if(keep) updateLoad(); else stopAnim();
}
function stopAnim(){
  clearInterval(mapS.timer); mapS.timer = null;
  $('mapPlay').textContent = '▶'; $('mapPlay').setAttribute('aria-label', 'Abspielen');
  updateLoad();
}
function toggleAnim(){
  if(mapS.timer) return stopAnim();
  $('mapPlay').textContent = '❚❚'; $('mapPlay').setAttribute('aria-label', 'Anhalten');
  if(mapS.idx >= mapS.frames.length - 1) showFrame(0);
  preloadAll();
  mapS.hold = 0;
  const fc = groupOf(mapS.kind) === 'fc';
  mapS.timer = setInterval(() => {
    const n = mapS.frames.length;
    // am Ende kurz stehen bleiben, dann von vorn
    if(mapS.idx >= n - 1){ if(++mapS.hold > 3){ mapS.hold = 0; showFrame(0); } return; }
    if(!frameReady(mapS.idx + 1)) return;   // auf das nächste Bild warten
    showFrame(mapS.idx + 1);
  }, fc ? 700 : 450);
  updateLoad();
}
function mapMsg(t, soft){
  const m = $('mapMsg'); m.textContent = t; m.hidden = !t; m.classList.toggle('soft', !!soft);
}
function mapFail(){
  mapS.ov?.setUrl('data:,');
  $('mapBar').hidden = true;
  mapMsg('');
  $('mapMsg').innerHTML = `Die Karte „${esc(MAPS[mapS.kind]?.name || '')}“ liefert der DWD gerade nicht (Dienst gestört oder Karte eingestellt). Die anderen Karten sind davon meist nicht betroffen. <a href="https://www.dwd.de/DE/leistungen/radarbild_film/radarbild_film.html" target="_blank" rel="noopener">Karten auf dwd.de</a>`;
  $('mapMsg').hidden = false;
}
function renderLegend2(layer){
  const box = $('mapLegend');
  if(!layer){ box.hidden = true; return; }
  box.hidden = false;
  const u = DWD_WMS + '?' + new URLSearchParams({service: 'WMS', version: '1.3.0', request: 'GetLegendGraphic', format: 'image/png', layer, width: 16, height: 12, legend_options: 'fontAntiAliasing:true;fontSize:11'});
  box.innerHTML = `<summary>Legende</summary><img alt="Legende der DWD-Karte" loading="lazy" src="${esc(u)}" onerror="this.replaceWith('Legende nicht verfügbar.')">`;
}
function darkScheme(){ return matchMedia('(prefers-color-scheme: dark)').matches; }
function baseAttribution(){
  return `Grundkarte: © <a href="https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_topplusopen.html" target="_blank" rel="noopener">BKG</a> (${new Date().getFullYear()}) <a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener">dl-de/by-2-0</a>${darkScheme() ? ', Daten verändert' : ''} · Wetter: © <a href="https://www.dwd.de/" target="_blank" rel="noopener">DWD</a>`;
}

async function initMap(){
  if(mapS.map || mapS.busy) return;
  mapS.busy = true;
  try{ mapS.L = await loadLeaflet(); }
  catch{ mapMsg('Kartenbibliothek konnte nicht geladen werden (keine Verbindung?).'); return; }
  finally{ mapS.busy = false; }
  if(mapS.map) return;
  const L = mapS.L, loc = curLoc() || DEFAULT_LOC;
  const m = mapS.map = L.map('map', {zoomControl: true, attributionControl: true, minZoom: 4, maxZoom: 11,
    maxBounds: [[25, -40], [75, 60]], tap: true}).setView([loc.lat, loc.lon], 7);
  m.attributionControl.setPrefix(false);
  // Grundkarte TopPlusOpen des BKG (Bundesamt für Kartographie und Geodäsie) mit Orten und Straßen
  mapS.base = L.tileLayer.wms(BKG_WMS, {layers: 'web_light', format: 'image/png', attribution: baseAttribution(), maxZoom: 11}).addTo(m);
  mapS.ov = L.imageOverlay('data:,', m.getBounds(), {opacity: .85, interactive: false, className: 'wx-ov'}).addTo(m);
  // kennt der Server kein 8-Bit-PNG, auf normales PNG umschalten
  // (nur wenn dasselbe Bild als PNG klappt: ein fehlendes Einzelbild soll nichts umstellen)
  mapS.ov.on('error', async () => {
    const f = mapS.frames[mapS.idx];
    if(mapS.fmt === 'image/png' || !f || mapS.fmtCheck) return;
    mapS.fmtCheck = true;
    const u8 = frameUrl(f);
    mapS.fmt = 'image/png'; const png = await imgOk(frameUrl(f)); mapS.fmt = 'image/png8';
    const ok8 = png && await imgOk(u8);
    mapS.fmtCheck = false;
    if(png && !ok8){ mapS.fmt = 'image/png'; store.set('wx.mapFmt', mapS.fmt); mapS.cache.clear(); showFrame(mapS.idx); }
  });
  mapS.marker = L.circleMarker([loc.lat, loc.lon], {radius: 7, color: '#fff', weight: 3, fillColor: '#e5342b', fillOpacity: 1}).addTo(m);
  let t;
  m.on('movestart', () => { clearTimeout(t); });
  m.on('moveend', () => { clearTimeout(t); t = setTimeout(() => {
    if(!mapS.frames.length) return;
    mapS.cache.clear();   // neuer Ausschnitt = neue Bilder
    showFrame(mapS.idx); preload(mapS.idx + 1, 3);
    if(mapS.timer) preloadAll();
  }, 250); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    m.attributionControl.removeAttribution(mapS.base.getAttribution());
    mapS.base.options.attribution = baseAttribution();
    m.attributionControl.addAttribution(mapS.base.options.attribution);
  });
  showMap(mapS.kind);
}
function renderMapTabs(){
  const g = groupOf(mapS.kind);
  document.querySelectorAll('[data-mgroup]').forEach(b => { const on = b.dataset.mgroup === g; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('mapTabs').innerHTML = Object.entries(MAPS).filter(([, c]) => c.group === g)
    .map(([k, c]) => `<button class="tab${k === mapS.kind ? ' on' : ''}" role="tab" aria-selected="${k === mapS.kind}" data-map="${k}">${c.name}</button>`).join('');
}
function showMap(kind){
  mapS.kind = MAPS[kind] ? kind : String(kind).startsWith('f_') ? 'f_rain' : 'radar';   // entfernte Karten (z. B. „Wetter“) ersetzen
  store.set('wx.map', mapS.kind);
  if(MAPS[mapS.kind].group === 'fc') store.set('wx.mapFc', mapS.kind); else store.set('wx.mapNow', mapS.kind);
  renderMapTabs();
  if(mapS.map) setupKind(mapS.kind);
}
function mapSetLoc(loc){
  if(!mapS.map || !loc) return;
  const ll = [loc.lat, loc.lon];
  if(!mapS.marker.getLatLng().equals(ll)){ mapS.marker.setLatLng(ll); mapS.map.setView(ll, mapS.map.getZoom()); }
}
// Karten auffrischen (neue Radarbilder, neuer Modelllauf)
function refreshMap(){
  if(!mapS.map) return;
  mapS.layer = {}; mapS.cache.clear();
  try{ Object.keys(localStorage).filter(k => k.startsWith('wx.wms.')).forEach(k => localStorage.removeItem(k)); }catch{}
  setupKind(mapS.kind);
}

$('mapTabs').addEventListener('click', e => { const b = e.target.closest('[data-map]'); if(b) showMap(b.dataset.map); });
$('mapGroups').addEventListener('click', e => {
  const b = e.target.closest('[data-mgroup]'); if(!b || b.dataset.mgroup === groupOf(mapS.kind)) return;
  const k = b.dataset.mgroup === 'fc' ? store.get('wx.mapFc', 'f_rain') : store.get('wx.mapNow', 'radar');
  showMap(MAPS[k] ? k : b.dataset.mgroup === 'fc' ? 'f_rain' : 'radar');
});
$('mapPlay').addEventListener('click', toggleAnim);
$('mapTime').addEventListener('input', e => { stopAnim(); showFrame(+e.target.value); preload(+e.target.value + 1, 2); });
showMap(mapS.kind);
// Leaflet und Karte erst laden, wenn die Karte ins Bild scrollt (spart Daten)
if('IntersectionObserver' in window){
  const io = new IntersectionObserver(es => { if(es.some(e => e.isIntersecting)){ io.disconnect(); initMap(); } }, {rootMargin: '1200px'});
  io.observe($('map'));
  // kurz nach dem Start im Hintergrund schon Kartenbibliothek und Zeitachse holen
  setTimeout(() => {
    if(mapS.map || document.querySelector('[data-sec="maps"]')?.classList.contains('sec-off')) return;
    loadLeaflet().catch(() => {});
    const c = MAPS[mapS.kind];
    if(c.anim || c.group === 'fc') layerMeta(c.cand[0], c.group === 'fc' ? 30 : 4);
    if(mapS.kind === 'radar') layerMeta(MAPS.radar.fc[0], 4);
  }, 1500);
}else initMap();

/* ================= Reihenfolge der Bereiche ================= */
const SECS = [['warn', 'Warnungen', 1], ['chips', 'Modell-Auswahl', 0], ['hours', 'Nächste 48 Stunden', 1], ['days', 'Nächste Tage', 1], ['tiles', 'Kacheln „Auf einen Blick“', 1], ['winter', 'Winter & Glätte', 0], ['act', 'Aktivitäten', 0], ['detail', 'Wetter-Details', 0], ['pollen', 'Pollenflug', 0], ['compare', 'Orte im Vergleich', 0], ['agree', 'Einigkeit der Modelle', 0], ['verify', 'Wie gut lagen die Modelle bisher?', 0]];
function secOrder(){
  const known = SECS.map(s => s[0]);
  const o = store.get('wx.order2', []).filter(x => known.includes(x.id));
  SECS.forEach(([id, , on], k) => { if(!o.some(x => x.id === id)) o.splice(Math.min(k, o.length), 0, {id, on: !!on}); });
  return o;
}
function applyOrder(){
  const main = document.querySelector('main'), foot = $('secEnd');
  secOrder().forEach(x => {
    const el = main.querySelector(`[data-sec="${x.id}"]`); if(!el) return;
    main.insertBefore(el, foot);
    el.classList.toggle('sec-off', !x.on);
  });
  mapS.map?.invalidateSize();
}
function renderOrder(){
  const o = secOrder(), name = id => SECS.find(s => s[0] === id)[1];
  $('orderList').innerHTML = o.map((x, i) => `<li class="ord${x.on ? '' : ' off'}">
    <label><input type="checkbox" data-ord-on="${x.id}" ${x.on ? 'checked' : ''}> ${name(x.id)}</label>
    <span class="ord-btns"><button data-ord-up="${i}" aria-label="${name(x.id)} nach oben" ${i ? '' : 'disabled'}>▲</button><button data-ord-down="${i}" aria-label="${name(x.id)} nach unten" ${i < o.length - 1 ? '' : 'disabled'}>▼</button></span>
  </li>`).join('');
}
$('orderList').addEventListener('click', e => {
  const up = e.target.closest('[data-ord-up]'), dn = e.target.closest('[data-ord-down]');
  if(!up && !dn) return;
  const o = secOrder(), i = +(up || dn).dataset[up ? 'ordUp' : 'ordDown'], j = up ? i - 1 : i + 1;
  if(j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  store.set('wx.order2', o); applyOrder(); renderOrder();
  $('orderList').querySelector(`[data-ord-${up ? 'up' : 'down'}="${j}"]`)?.focus();
});
$('orderList').addEventListener('change', e => {
  const c = e.target.closest('[data-ord-on]'); if(!c) return;
  const o = secOrder(); o.find(x => x.id === c.dataset.ordOn).on = c.checked;
  store.set('wx.order2', o); applyOrder(); renderOrder();
});
$('orderReset').addEventListener('click', () => { store.set('wx.order2', []); applyOrder(); renderOrder(); });
applyOrder();

/* ================= Rückblick (historische Daten) =================
   Tageswerte von Open-Meteo: Historical Weather API (Reanalyse ERA5/ERA5-Land und ECMWF-IFS-Analysen,
   reicht bis gestern), Lücken der letzten Tage aus der Forecast-API (past_days).
   Vergleich mit dem Mittel 1991–2020 (WMO-Referenzperiode), ebenfalls aus der Reanalyse. */
const HIST_D = 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration,wind_gusts_10m_max,snowfall_sum';
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
let view = store.get('wx.view', 'fc');
let histP = store.get('wx.histP', '30');
const hist = {key: null, busy: false};
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return ymd(d); };
// Tag im Jahr als Index 0–365 (Schaltjahr-Kalender, damit der 29. Februar seinen Platz hat)
const doyOf = s => { const [, m, d] = s.split('-').map(Number); return Math.round((Date.UTC(2000, m - 1, d) - Date.UTC(2000, 0, 1)) / 864e5); };

async function omGet(base, loc, params){
  const u = new URL(base);
  u.search = new URLSearchParams({latitude: loc.lat, longitude: loc.lon, timezone: 'auto', ...params});
  const r = await fetch(u);
  if(!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// Mittel 1991–2020 je Kalendertag, geglättet (sonst springen die Werte von Tag zu Tag)
function calcNormals(j){
  const D = j.daily, N = 366;
  const acc = ['tx', 'tn', 'p', 's'].reduce((o, k) => (o[k] = {sum: new Float64Array(N), n: new Float64Array(N)}, o), {});
  const src = {tx: D.temperature_2m_max, tn: D.temperature_2m_min, p: D.precipitation_sum, s: D.sunshine_duration};
  D.time.forEach((t, i) => { const k = doyOf(t); for(const v in src){ const x = src[v]?.[i]; if(x != null){ acc[v].sum[k] += x; acc[v].n[k]++; } } });
  const smooth = (v, w) => Array.from({length: N}, (_, k) => {
    let s = 0, n = 0;
    for(let d = -w; d <= w; d++){ const q = (k + d + N) % N; s += acc[v].sum[q]; n += acc[v].n[q]; }
    return n ? Math.round(s / n * 100) / 100 : null;
  });
  return {tx: smooth('tx', 7), tn: smooth('tn', 7), p: smooth('p', 15), s: smooth('s', 10)};
}
async function loadHist(force = false){
  const loc = curLoc(); if(!loc) return;
  const lk = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`, nk = `${loc.lat.toFixed(1)},${loc.lon.toFixed(1)}`;
  const today = ymd(new Date()), yest = addDays(today, -1);
  const from = (() => { const d = dateOf(today); d.setDate(1); d.setMonth(d.getMonth() - 12); return ymd(d); })();
  let data = store.get('wx.hist.' + lk, null), norm = store.get('wx.norm.' + nk, null);
  const fresh = data && data.to === yest && Date.now() - data.at < 3 * 3600e3;
  if(data) renderHist(data, norm);
  else $('histTiles').innerHTML = '<p class="hint">Lade Rückblick …</p>';
  if(hist.busy || (fresh && norm && !force)) return;
  hist.busy = true;
  try{
    if(!fresh || force){
      const [arch, rec] = await Promise.allSettled([
        omGet('https://archive-api.open-meteo.com/v1/archive', loc, {start_date: from, end_date: yest, daily: HIST_D}),
        omGet('https://api.open-meteo.com/v1/forecast', loc, {daily: HIST_D, past_days: 31, forecast_days: 1})
      ]);
      if(arch.status !== 'fulfilled' && rec.status !== 'fulfilled') throw new Error('keine Daten');
      const days = {};
      const add = (j, prefer) => {
        const D = j?.daily; if(!D?.time) return;
        D.time.forEach((t, i) => {
          if(t < from || t > yest) return;
          const v = {tx: D.temperature_2m_max?.[i], tn: D.temperature_2m_min?.[i], p: D.precipitation_sum?.[i], s: D.sunshine_duration?.[i], g: D.wind_gusts_10m_max?.[i], sn: D.snowfall_sum?.[i]};
          const old = days[t];
          if(!old || (old.tx == null && v.tx != null) || (prefer && v.tx != null && old.tx == null)) days[t] = v;
        });
      };
      add(arch.value, true); add(rec.value, false);
      const list = Object.keys(days).sort().map(t => ({t, ...days[t]}));
      data = {at: Date.now(), from, to: yest, list, src: {arch: arch.status === 'fulfilled', rec: rec.status === 'fulfilled'}};
      store.set('wx.hist.' + lk, data);
    }
    if(!norm){
      try{
        const j = await omGet('https://archive-api.open-meteo.com/v1/archive', loc, {start_date: '1991-01-01', end_date: '2020-12-31', daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration'});
        norm = calcNormals(j); norm.at = Date.now();
        store.set('wx.norm.' + nk, norm);
      }catch{ /* ohne Vergleichswerte weiter */ }
    }
    if(lk === `${curLoc().lat.toFixed(2)},${curLoc().lon.toFixed(2)}`) renderHist(data, norm);
  }catch{
    if(!data) $('histTiles').innerHTML = '<p class="hint">Rückblick konnte nicht geladen werden. Bitte Internetverbindung prüfen.</p>';
  }finally{
    hist.busy = false;
    const c = curLoc();
    if(view === 'hist' && c && lk !== `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`) loadHist();
  }
}

const sum = a => a.reduce((s, v) => s + (v ?? 0), 0);
const avg = a => { const v = a.filter(x => x != null); return v.length ? sum(v) / v.length : null; };
const signed = (v, unit = '°') => v == null ? '' : (v > 0.05 ? '+' : v < -0.05 ? '−' : '±') + fmt1(Math.abs(v)) + unit;
const tm = d => d.tx != null && d.tn != null ? (d.tx + d.tn) / 2 : null;

function renderHist(data, norm){
  if(!data?.list?.length) return;
  const yest = data.to;
  const nD = (d, k) => norm?.[k]?.[doyOf(d.t)] ?? null;
  let sel;
  if(histP === '12') sel = data.list;
  else { const n = +histP, start = addDays(yest, -(n - 1)); sel = data.list.filter(d => d.t >= start); }
  if(!sel.length) return;
  // Kacheln
  const T = avg(sel.map(tm)), Tn = norm ? avg(sel.map(d => (nD(d, 'tx') + nD(d, 'tn')) / 2)) : null;
  const P = sum(sel.map(d => d.p)), Pn = norm ? sum(sel.map(d => nD(d, 'p'))) : null;
  const S = sum(sel.map(d => d.s)) / 3600, Sn = norm ? sum(sel.map(d => nD(d, 's'))) / 3600 : null;
  const warm = sel.reduce((a, b) => (b.tx ?? -99) > (a.tx ?? -99) ? b : a), cold = sel.reduce((a, b) => (b.tn ?? 99) < (a.tn ?? 99) ? b : a);
  const gust = sel.reduce((a, b) => (b.g ?? 0) > (a.g ?? 0) ? b : a);
  const cnt = f => sel.filter(f).length;
  const dLbl = d => `${WD[dateOf(d.t).getDay()]} ${dateOf(d.t).getDate()}.${dateOf(d.t).getMonth() + 1}.`;
  const pct = (a, b) => b ? Math.round(a / b * 100) + ' % vom Mittel' : '';
  const anomC = v => v == null ? 'var(--mute)' : v > 0.5 ? '#e8463a' : v < -0.5 ? '#3d7be0' : 'var(--mute)';
  const tiles = [
    ['Ø Temperatur', fmt1(T) + '°', Tn != null ? `<b style="color:${anomC(T - Tn)}">${signed(T - Tn)}</b> zum Mittel` : ''],
    ['Niederschlag', fmt1(P) + ' mm', Pn != null ? pct(P, Pn) : ''],
    ['Sonne', Math.round(S) + ' h', Sn != null ? pct(S, Sn) : ''],
    ['Wärmster Tag', r0(warm.tx) + '°', dLbl(warm)],
    ['Kälteste Nacht', r0(cold.tn) + '°', dLbl(cold)],
    ['Stärkste Böe', r0(gust.g) + ' km/h', dLbl(gust)],
    ['Regentage', cnt(d => (d.p ?? 0) >= 1), 'mind. 1 mm'],
    ['Frosttage', cnt(d => (d.tn ?? 9) < 0), 'Tiefst unter 0°']
  ];
  if(histP === '12') tiles.push(['Sommertage', cnt(d => (d.tx ?? 0) >= 25), 'Höchst ab 25°'], ['Eistage', cnt(d => (d.tx ?? 9) < 0), 'ganztags unter 0°']);
  const span = histP === '12' ? `${MON[dateOf(sel[0].t).getMonth()]} ${dateOf(sel[0].t).getFullYear()} bis gestern` : `${dLbl(sel[0])} bis ${dLbl(sel.at(-1))}`;
  $('histTiles').innerHTML = `<p class="hint hist-span">${span}</p>` + tiles.map(([k, v, s]) => `<div class="htile"><span>${k}</span><b>${v}</b><small>${s}</small></div>`).join('');
  $('histExtra').hidden = histP !== '12';
  if(histP === '12'){ drawHistMonths(sel, norm, nD); drawHistYearDays(sel, norm, nD); } else drawHistDays(sel, norm, nD);
  renderDayList(sel, nD);
  const anyRec = !data.src?.arch;
  $('histSrc').textContent = `Daten: Open-Meteo, Reanalyse (ERA5/ERA5-Land von Copernicus) und Analysen des ECMWF-Modells${anyRec ? ', ergänzt um die jüngsten Modellanalysen' : ''}. Das sind berechnete Werte auf einem Gitter von 9 bis 25 km, keine Stationsmessung; Gewitterregen und Nachtfrost in Senken können vor Ort abweichen. ${norm ? 'Mittel = Durchschnitt 1991–2020 (internationale Referenzperiode), aus derselben Quelle.' : 'Vergleichswerte 1991–2020 gerade nicht verfügbar.'}`;
}

function chartBase(svg, W, H){
  svg.setAttribute('width', W); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const css = getComputedStyle(document.documentElement);
  return {mute: css.getPropertyValue('--mute').trim() || '#667', line: css.getPropertyValue('--line').trim() || '#ddd'};
}
function drawHistDays(sel, norm, nD){
  const n = sel.length, step = n <= 7 ? 46 : 26, padL = 30, padR = 16;
  // Temperatur: Balken von Tiefst bis Höchst, gestrichelt das Mittel 1991–2020
  {
    const svg = $('histT'), W = padL + padR + step * n, H = 250, yTop = 24, yBot = 206;
    const {mute, line} = chartBase(svg, W, H);
    const vals = sel.flatMap(d => [d.tx, d.tn]).concat(norm ? sel.flatMap(d => [nD(d, 'tx'), nD(d, 'tn')]) : []).filter(v => v != null);
    let lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    if(hi - lo < 8){ const m = (hi + lo) / 2; lo = Math.floor(m - 4); hi = Math.ceil(m + 4); }
    const y = v => yBot - (v - lo) / (hi - lo) * (yBot - yTop), x = k => padL + step * (k + .5);
    let o = '';
    const g = Math.max(2, Math.round((hi - lo) / 5 / 2) * 2);
    for(let v = Math.ceil(lo / g) * g; v <= hi; v += g){
      o += `<line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="${line}" ${v === 0 ? 'stroke-width="1.6"' : 'stroke-dasharray="3 4"'}/>`;
      o += `<text class="yax" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="${mute}">${v}°</text>`;
    }
    if(norm){
      const path = k => sel.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(nD(d, k)).toFixed(1)}`).join(' ');
      o += `<path d="${path('tx')}" fill="none" stroke="#e8463a" stroke-width="1.6" stroke-dasharray="5 4" opacity=".75"/>`;
      o += `<path d="${path('tn')}" fill="none" stroke="#3d7be0" stroke-width="1.6" stroke-dasharray="5 4" opacity=".75"/>`;
    }
    sel.forEach((d, i) => {
      if(d.tx == null || d.tn == null) return;
      const bw = step * (n <= 7 ? .42 : .56);
      o += `<defs><linearGradient id="hg${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tCol(d.tx)}"/><stop offset="1" stop-color="${tCol(d.tn)}"/></linearGradient></defs>`;
      o += `<rect x="${x(i) - bw / 2}" y="${y(d.tx)}" width="${bw}" height="${Math.max(2, y(d.tn) - y(d.tx))}" rx="${bw / 2}" fill="url(#hg${i})"/>`;
      const fs = n <= 7 ? 13 : 10;
      o += `<text x="${x(i)}" y="${y(d.tx) - 5}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="currentColor">${r0(d.tx)}</text>`;
      o += `<text x="${x(i)}" y="${y(d.tn) + fs + 3}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${mute}">${r0(d.tn)}</text>`;
    });
    sel.forEach((d, i) => {
      const dt = dateOf(d.t);
      if(n <= 7 || i % 3 === 0 || i === n - 1) o += `<text x="${x(i)}" y="${H - 22}" text-anchor="middle" font-size="11" font-weight="700" fill="${mute}">${n <= 7 ? WD[dt.getDay()] : dt.getDate() + '.'}</text>`;
      if(n <= 7 || dt.getDate() === 1 || i === 0) o += `<text x="${x(i)}" y="${H - 7}" text-anchor="middle" font-size="10" fill="${mute}">${n <= 7 ? dt.getDate() + '.' + (dt.getMonth() + 1) + '.' : MON[dt.getMonth()]}</text>`;
    });
    svg.innerHTML = o;
    setProbe(svg, sel.map((_, i) => x(i)), i => histDayInfo(sel[i], nD));
    $('histTHint').textContent = `Balken: Tiefst- bis Höchstwert jedes Tages.${norm ? ' Gestrichelt: mittlere Höchst- (rot) und Tiefstwerte (blau) 1991–2020 für diese Tage.' : ''}`;
  }
  // Niederschlag: Tagesmengen und Summe im Vergleich zum Mittel
  {
    const svg = $('histP'), W = padL + padR + step * n, H = 200, yTop = 26, yBot = 160;
    const {mute, line} = chartBase(svg, W, H);
    const pmax = Math.max(5, ...sel.map(d => d.p ?? 0)) * 1.1;
    const y = v => yBot - v / pmax * (yBot - yTop), x = k => padL + step * (k + .5);
    let o = `<line x1="${padL}" y1="${yBot}" x2="${W - padR}" y2="${yBot}" stroke="${line}"/>`;
    // Summenkurve (eigene Skala): durchgezogen gemessen, gestrichelt Mittel
    let c = 0, cn = 0; const C = [], CN = [];
    sel.forEach(d => { c += d.p ?? 0; cn += norm ? nD(d, 'p') ?? 0 : 0; C.push(c); CN.push(cn); });
    const cmax = Math.max(1, c, cn) * 1.08, yc = v => yBot - v / cmax * (yBot - yTop);
    if(norm) o += `<path d="${CN.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yc(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${mute}" stroke-width="1.6" stroke-dasharray="5 4"/>`;
    o += `<path d="${C.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yc(v).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--rain)" stroke-width="2.2" opacity=".55"/>`;
    sel.forEach((d, i) => {
      const p = d.p ?? 0; if(p < 0.05) return;
      const bw = step * .6, snow = (d.sn ?? 0) > 0.5 * p / 0.7 && (d.sn ?? 0) > 0;
      o += `<rect x="${x(i) - bw / 2}" y="${y(p)}" width="${bw}" height="${yBot - y(p)}" rx="3" fill="${snow ? 'var(--snow)' : 'var(--rain)'}"/>`;
      if(p >= 1) o += `<text x="${x(i)}" y="${y(p) - 4}" text-anchor="middle" font-size="${n <= 7 ? 12 : 10}" font-weight="800" fill="currentColor">${n <= 7 ? fmt1(p) : r0(p)}</text>`;
    });
    o += `<text x="${W - padR}" y="${yc(c) - 6}" text-anchor="end" font-size="11" font-weight="800" fill="var(--rain)">Σ ${r0(c)} mm</text>`;
    sel.forEach((d, i) => { const dt = dateOf(d.t); if(n <= 7 || i % 3 === 0 || i === n - 1) o += `<text x="${x(i)}" y="${H - 22}" text-anchor="middle" font-size="11" font-weight="700" fill="${mute}">${n <= 7 ? WD[dt.getDay()] : dt.getDate() + '.'}</text>`; });
    svg.innerHTML = o;
    setProbe(svg, sel.map((_, i) => x(i)), i => histDayInfo(sel[i], nD));
    $('histPHint').textContent = `Balken: Tagesmenge (grau-blau = überwiegend Schnee). Linie: aufsummierte Menge${norm ? `, gestrichelt die mittlere Summe 1991–2020 (${r0(cn)} mm)` : ''}.`;
  }
}
function drawHistMonths(sel, norm, nD){
  // Monatswerte
  const M = [];
  sel.forEach(d => {
    const k = d.t.slice(0, 7);
    let m = M.at(-1); if(!m || m.k !== k){ m = {k, days: []}; M.push(m); }
    m.days.push(d);
  });
  M.forEach(m => {
    m.t = avg(m.days.map(tm)); m.p = sum(m.days.map(d => d.p));
    m.tn = norm ? avg(m.days.map(d => (nD(d, 'tx') + nD(d, 'tn')) / 2)) : null;
    m.pn = norm ? sum(m.days.map(d => nD(d, 'p'))) : null;
    const [y, mo] = m.k.split('-').map(Number);
    m.full = new Date(y, mo, 0).getDate() === m.days.length;
    m.txm = avg(m.days.map(d => d.tx)); m.tnm = avg(m.days.map(d => d.tn));
    m.txAbs = Math.max(...m.days.map(d => d.tx ?? -99)); m.tnAbs = Math.min(...m.days.map(d => d.tn ?? 99));
    m.ntx = norm ? avg(m.days.map(d => nD(d, 'tx'))) : null; m.ntn = norm ? avg(m.days.map(d => nD(d, 'tn'))) : null;
    m.lbl = MON[mo - 1]; m.y = y;
  });
  const n = M.length, step = 52, padL = 30, padR = 12;
  const xl = (o, mute) => M.forEach((m, i) => {
    const x = padL + step * (i + .5);
    o.s += `<text x="${x}" y="${o.H - 20}" text-anchor="middle" font-size="12" font-weight="700" fill="${mute}">${m.lbl}${m.full ? '' : '*'}</text>`;
    if(i === 0 || m.lbl === 'Jan') o.s += `<text x="${x}" y="${o.H - 5}" text-anchor="middle" font-size="10" fill="${mute}">${m.y}</text>`;
  });
  // Temperatur, wie sie war: Balken = mittlerer Tiefst- bis mittlerer Höchstwert, dünne Linie = tiefster bis höchster Wert
  {
    const svg = $('histT'), W = padL + padR + step * n, H = 300, yTop = 30, yBot = 248;
    const {mute, line} = chartBase(svg, W, H);
    const o = {s: '', H};
    const vals = M.flatMap(m => [m.txAbs, m.tnAbs, m.ntx, m.ntn]).filter(v => v != null && Math.abs(v) < 90);
    let lo = Math.floor(Math.min(...vals) - 2), hi = Math.ceil(Math.max(...vals) + 3);
    const y = v => yBot - (v - lo) / (hi - lo || 1) * (yBot - yTop);
    const g = (hi - lo) > 30 ? 10 : 5;
    for(let v = Math.ceil(lo / g) * g; v <= hi; v += g){
      o.s += `<line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="${line}" ${v === 0 ? 'stroke-width="1.6"' : 'stroke-dasharray="3 4"'}/>`;
      o.s += `<text class="yax" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="${mute}">${v}°</text>`;
    }
    M.forEach((m, i) => {
      const x = padL + step * (i + .5), bw = step * .44;
      if(m.txm == null || m.tnm == null) return;
      o.s += `<line x1="${x}" y1="${y(m.txAbs)}" x2="${x}" y2="${y(m.tnAbs)}" stroke="${mute}" stroke-width="1.5" opacity=".6"/>`;
      o.s += `<line x1="${x - 5}" y1="${y(m.txAbs)}" x2="${x + 5}" y2="${y(m.txAbs)}" stroke="${mute}" stroke-width="1.5"/><line x1="${x - 5}" y1="${y(m.tnAbs)}" x2="${x + 5}" y2="${y(m.tnAbs)}" stroke="${mute}" stroke-width="1.5"/>`;
      o.s += `<defs><linearGradient id="mg${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tCol(m.txm)}"/><stop offset="1" stop-color="${tCol(m.tnm)}"/></linearGradient></defs>`;
      o.s += `<rect x="${x - bw / 2}" y="${y(m.txm)}" width="${bw}" height="${Math.max(3, y(m.tnm) - y(m.txm))}" rx="${bw / 2}" fill="url(#mg${i})" opacity="${m.full ? 1 : .6}"/>`;
      if(m.ntx != null){
        o.s += `<line x1="${x - bw / 2 - 5}" y1="${y(m.ntx)}" x2="${x + bw / 2 + 5}" y2="${y(m.ntx)}" stroke="#e8463a" stroke-width="2" stroke-dasharray="3 2"/>`;
        o.s += `<line x1="${x - bw / 2 - 5}" y1="${y(m.ntn)}" x2="${x + bw / 2 + 5}" y2="${y(m.ntn)}" stroke="#3d7be0" stroke-width="2" stroke-dasharray="3 2"/>`;
      }
      o.s += `<text x="${x}" y="${y(m.txAbs) - 6}" text-anchor="middle" font-size="10" fill="${mute}">${r0(m.txAbs)}</text>`;
      o.s += `<text x="${x}" y="${y(m.tnAbs) + 13}" text-anchor="middle" font-size="10" fill="${mute}">${r0(m.tnAbs)}</text>`;
      o.s += `<text x="${x + bw / 2 + 3}" y="${y(m.txm) + 4}" font-size="11" font-weight="800" fill="currentColor">${r0(m.txm)}</text>`;
      o.s += `<text x="${x + bw / 2 + 3}" y="${y(m.tnm) + 4}" font-size="11" font-weight="700" fill="${mute}">${r0(m.tnm)}</text>`;
    });
    xl(o, mute);
    svg.innerHTML = o.s;
    setProbe(svg, M.map((_, i) => padL + step * (i + .5)), i => histMonthInfo(M[i]));
    $('histTHint').textContent = `Farbiger Balken: durchschnittlicher Tiefst- bis Höchstwert im Monat (Zahlen rechts daneben). Dünne Linie: tiefster und höchster Wert des Monats.${norm ? ' Gestrichelt: mittlere Höchst- (rot) und Tiefstwerte (blau) 1991–2020.' : ''} * = Monat noch nicht vollständig.`;
  }
  // Temperatur: Abweichung vom Mittel (wärmer rot, kälter blau), sonst Monatsmittel
  {
    const svg = $('histA'), W = padL + padR + step * n, H = 262, yTop = 30, yBot = 190;
    const {mute, line} = chartBase(svg, W, H);
    const o = {s: '', H};
    if(norm){
      const A = M.map(m => m.t != null && m.tn != null ? m.t - m.tn : 0);
      const amax = Math.max(2, ...A.map(Math.abs)) * 1.25, y0 = (yTop + yBot) / 2, y = v => y0 - v / amax * (yBot - yTop) / 2;
      o.s += `<line x1="${padL}" y1="${y0}" x2="${W - padR}" y2="${y0}" stroke="${mute}" stroke-width="1.4"/>`;
      o.s += `<text class="yax" x="${padL - 6}" y="${y0 + 4}" text-anchor="end" font-size="10" fill="${mute}">Ø</text>`;
      [-2, 2].forEach(v => { if(Math.abs(v) < amax){ o.s += `<line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="${line}" stroke-dasharray="3 4"/><text class="yax" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="${mute}">${v > 0 ? '+' : '−'}2°</text>`; } });
      M.forEach((m, i) => {
        const a = A[i], x = padL + step * (i + .5), bw = step * .56;
        o.s += `<rect x="${x - bw / 2}" y="${Math.min(y(a), y0)}" width="${bw}" height="${Math.max(1.5, Math.abs(y(a) - y0))}" rx="4" fill="${a >= 0 ? '#e8463a' : '#3d7be0'}" opacity="${m.full ? 1 : .55}"/>`;
        o.s += `<text x="${x}" y="${a >= 0 ? y(a) - 6 : y(a) + 15}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${signed(a)}</text>`;
        o.s += `<text x="${x}" y="${yBot + 22}" text-anchor="middle" font-size="11" fill="${mute}">${fmt1(m.t)}°</text>`;
      });
      $('histAHint').textContent = 'Balken: Abweichung der Monatstemperatur vom Mittel 1991–2020 (rot wärmer, blau kälter). Darunter das Monatsmittel. * = Monat noch nicht vollständig, verglichen mit denselben Tagen.';
    }else{
      const lo = Math.floor(Math.min(...M.map(m => m.t ?? 0)) - 2), hi = Math.ceil(Math.max(...M.map(m => m.t ?? 0)) + 2);
      const y = v => yBot - (v - lo) / (hi - lo || 1) * (yBot - yTop);
      M.forEach((m, i) => { const x = padL + step * (i + .5); o.s += `<circle cx="${x}" cy="${y(m.t)}" r="6" fill="${tCol(m.t)}"/><text x="${x}" y="${y(m.t) - 10}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${fmt1(m.t)}°</text>`; });
      $('histAHint').textContent = 'Monatsmittel der Temperatur. * = Monat noch nicht vollständig.';
    }
    xl(o, mute);
    svg.innerHTML = o.s;
    setProbe(svg, M.map((_, i) => padL + step * (i + .5)), i => histMonthInfo(M[i]));
  }
  // Niederschlag: Monatssumme, Strich = Mittel
  {
    const svg = $('histP'), W = padL + padR + step * n, H = 246, yTop = 26, yBot = 176;
    const {mute, line} = chartBase(svg, W, H);
    const o = {s: `<line x1="${padL}" y1="${yBot}" x2="${W - padR}" y2="${yBot}" stroke="${line}"/>`, H};
    const pmax = Math.max(20, ...M.map(m => Math.max(m.p, m.pn ?? 0))) * 1.12, y = v => yBot - v / pmax * (yBot - yTop);
    M.forEach((m, i) => {
      const x = padL + step * (i + .5), bw = step * .56;
      o.s += `<rect x="${x - bw / 2}" y="${y(m.p)}" width="${bw}" height="${yBot - y(m.p)}" rx="4" fill="var(--rain)" opacity="${m.full ? 1 : .55}"/>`;
      if(m.pn != null) o.s += `<line x1="${x - bw / 2 - 4}" y1="${y(m.pn)}" x2="${x + bw / 2 + 4}" y2="${y(m.pn)}" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;
      o.s += `<text x="${x}" y="${Math.min(y(m.p), m.pn != null ? y(m.pn) : 1e9) - 6}" text-anchor="middle" font-size="11" font-weight="800" fill="currentColor">${r0(m.p)}</text>`;
      if(m.pn) o.s += `<text x="${x}" y="${yBot + 14}" text-anchor="middle" font-size="10" fill="${mute}">${Math.round(m.p / m.pn * 100)}%</text>`;
    });
    xl(o, mute);
    svg.innerHTML = o.s;
    setProbe(svg, M.map((_, i) => padL + step * (i + .5)), i => histMonthInfo(M[i]));
    $('histPHint').textContent = `Balken: Niederschlag im Monat (mm).${norm ? ' Querstrich: Mittel 1991–2020, darunter der Anteil davon in Prozent.' : ''}`;
  }
}

/* 12 Monate: jeder Tag als schmaler Balken (Tiefst bis Höchst), zum Wischen */
function drawHistYearDays(sel, norm, nD){
  const svg = $('histD'), n = sel.length, step = 9, padL = 30, padR = 10;
  const W = padL + padR + step * n, H = 250, yTop = 16, yBot = 206;
  const {mute, line} = chartBase(svg, W, H);
  const vals = sel.flatMap(d => [d.tx, d.tn]).filter(v => v != null);
  const lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
  const y = v => yBot - (v - lo) / (hi - lo || 1) * (yBot - yTop), x = k => padL + step * (k + .5);
  let o = '';
  const g = (hi - lo) > 30 ? 10 : 5;
  for(let v = Math.ceil(lo / g) * g; v <= hi; v += g){
    o += `<line x1="${padL}" y1="${y(v)}" x2="${W - padR}" y2="${y(v)}" stroke="${line}" ${v === 0 ? 'stroke-width="1.6"' : 'stroke-dasharray="3 4"'}/>`;
    o += `<text class="yax" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="${mute}">${v}°</text>`;
  }
  sel.forEach((d, i) => {
    const dt = dateOf(d.t);
    if(dt.getDate() === 1){
      o += `<line x1="${x(i) - step / 2}" y1="${yTop}" x2="${x(i) - step / 2}" y2="${yBot + 4}" stroke="${line}" stroke-width="1.5"/>`;
      o += `<text x="${x(i) - step / 2 + 4}" y="${H - 22}" font-size="12" font-weight="700" fill="${mute}">${MON[dt.getMonth()]}</text>`;
      if(dt.getMonth() === 0 || i < 3) o += `<text x="${x(i) - step / 2 + 4}" y="${H - 7}" font-size="10" fill="${mute}">${dt.getFullYear()}</text>`;
    }
    if(d.tx == null || d.tn == null) return;
    o += `<rect x="${x(i) - 3}" y="${y(d.tx)}" width="6" height="${Math.max(2, y(d.tn) - y(d.tx))}" rx="3" fill="${tCol(tm(d))}"><title>${dateOf(d.t).getDate()}.${dateOf(d.t).getMonth() + 1}.: ${r0(d.tn)}° bis ${r0(d.tx)}°</title></rect>`;
  });
  if(norm){
    const path = k => sel.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(nD(d, k)).toFixed(1)}`).join(' ');
    o += `<path d="${path('tx')}" fill="none" stroke="#e8463a" stroke-width="1.6" stroke-dasharray="5 4" opacity=".8"/>`;
    o += `<path d="${path('tn')}" fill="none" stroke="#3d7be0" stroke-width="1.6" stroke-dasharray="5 4" opacity=".8"/>`;
  }
  svg.innerHTML = o;
  setProbe(svg, sel.map((_, i) => x(i)), i => histDayInfo(sel[i], nD));
  const wrap = svg.parentElement; wrap.scrollLeft = wrap.scrollWidth;   // neueste Tage zuerst sichtbar
  $('histDHint').textContent = `Jeder Balken ist ein Tag: Tiefst- bis Höchstwert, Farbe nach Tagesmittel. Zum Zurückblättern nach rechts wischen, die Skala bleibt stehen.${norm ? ' Gestrichelt: mittlere Höchst- und Tiefstwerte 1991–2020.' : ''}`;
}
/* Tagesliste: 7/30 Tage als eine Tabelle, 12 Monate nach Monaten aufklappbar (neueste zuerst) */
function renderDayList(sel, nD){
  const cell = (v, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${v}</td>`;
  const row = d => {
    const a = nD(d, 'tx') != null && tm(d) != null ? tm(d) - (nD(d, 'tx') + nD(d, 'tn')) / 2 : null;
    const dt = dateOf(d.t);
    return `<tr><th>${WD[dt.getDay()]} ${dt.getDate()}.${dt.getMonth() + 1}.</th>`
      + cell(r0(d.tn) + '°', (d.tn ?? 9) < 0 ? 'frost' : '')
      + cell(r0(d.tx) + '°', (d.tx ?? 0) >= 30 ? 'hot' : (d.tx ?? 0) >= 25 ? 'warm' : '')
      + cell(a == null ? '' : signed(a), a == null ? '' : a > 2 ? 'hot' : a < -2 ? 'frost' : 'mute')
      + cell((d.p ?? 0) >= 0.1 ? fmt1(d.p) : '–', (d.p ?? 0) >= 10 ? 'wet' : '')
      + cell(d.s != null ? fmt1(d.s / 3600) : '–')
      + cell(r0(d.g), (d.g ?? 0) >= 65 ? 'hot' : '') + '</tr>';
  };
  const head = '<thead><tr><th>Tag</th><th>Tief</th><th>Hoch</th><th>Abw.</th><th>mm</th><th>Sonne h</th><th>Böe</th></tr></thead>';
  const table = days => `<div class="scroll"><table class="hist-table">${head}<tbody>${[...days].reverse().map(row).join('')}</tbody></table></div>`;
  let html;
  if(histP !== '12') html = table(sel);
  else{
    const M = [];
    sel.forEach(d => { const k = d.t.slice(0, 7); let m = M.at(-1); if(!m || m.k !== k){ m = {k, days: []}; M.push(m); } m.days.push(d); });
    const open = store.get('wx.histOpen', M.at(-1)?.k);
    html = M.reverse().map(m => {
      const [y, mo] = m.k.split('-').map(Number);
      return `<details class="hist-month" data-m="${m.k}" ${m.k === open ? 'open' : ''}><summary><b>${MON[mo - 1]} ${y}</b><span>Ø ${fmt1(avg(m.days.map(tm)))}° · ${r0(sum(m.days.map(d => d.p)))} mm · ${r0(sum(m.days.map(d => d.s)) / 3600)} h Sonne</span></summary>${table(m.days)}</details>`;
    }).join('');
  }
  $('histDays').innerHTML = html + '<p class="hint">Abw. = Abweichung des Tagesmittels vom Mittel 1991–2020. Blau: Frost bzw. deutlich kälter, Rot: ab 30° bzw. deutlich wärmer.</p>';
}
$('histDays').addEventListener('toggle', e => { const d = e.target.closest?.('[data-m]'); if(d && d.open) store.set('wx.histOpen', d.dataset.m); }, true);

function showView(v){
  const prev = view;
  view = ['hist', 'maps'].includes(v) ? v : 'fc';
  store.set('wx.view', view);
  document.querySelectorAll('[data-view]').forEach(b => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute(b.closest('#dock') ? 'aria-current' : 'aria-selected', on); });
  const main = document.querySelector('main');
  ['hist', 'maps'].forEach(k => { main.classList.toggle('view-' + k, view === k); document.documentElement.classList.toggle('v-' + k, view === k); });
  $('history').hidden = view !== 'hist';
  if(prev !== view && prev != null) window.scrollTo(0, 0);
  if(view === 'hist') loadHist();
  if(view === 'maps'){ if(mapS.map) requestAnimationFrame(() => mapS.map.invalidateSize()); else initMap(); }
}
function showHistP(p){
  histP = ['7', '30', '12'].includes(p) ? p : '30';
  store.set('wx.histP', histP);
  document.querySelectorAll('[data-hp]').forEach(b => { const on = b.dataset.hp === histP; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  if(view === 'hist') loadHist();
}
$('views').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if(b) showView(b.dataset.view); });
$('histPeriods').addEventListener('click', e => { const b = e.target.closest('[data-hp]'); if(b) showHistP(b.dataset.hp); });
showHistP(histP);
showView(view);

/* ================= Pollenflug =================
   1. Wahl: Pollenflug-Gefahrenindex des DWD (opendata.dwd.de, einmal täglich gegen 11 Uhr, heute/morgen/übermorgen,
      27 Regionen). Der DWD liefert zu den Regionen keine Koordinaten; wir ordnen den Ort über ungefähre
      Regionsmittelpunkte zu (eigene Schätzung), die Region lässt sich in der Karte selbst wählen.
   2. Wahl (außerhalb Deutschlands oder wenn der DWD nicht erreichbar ist): Open-Meteo Air Quality (CAMS Europa,
      Pollenkörner je m³, nur in der Pollensaison, 4 Tage). */
const POLLEN_URL = 'https://opendata.dwd.de/climate_environment/health/alerts/s31fg.json';
const POLLEN_REGIONS = [
  [11, 'Schleswig-Holstein/Hamburg: Inseln und Marschen', [[54.4, 8.7]]],
  [12, 'Schleswig-Holstein/Hamburg: Geest', [[54.1, 9.8], [53.6, 10.0]]],
  [20, 'Mecklenburg-Vorpommern', [[53.8, 12.5], [54.1, 13.4]]],
  [31, 'Westliches Niedersachsen/Bremen', [[52.8, 7.8], [53.1, 8.8]]],
  [32, 'Östliches Niedersachsen', [[52.4, 10.2], [53.0, 10.6]]],
  [41, 'NRW: Rheinisch-Westfälisches Tiefland', [[51.5, 7.0], [51.9, 7.6]]],
  [42, 'NRW: Ostwestfalen', [[52.0, 8.7]]],
  [43, 'NRW: Mittelgebirge', [[51.1, 7.9], [50.6, 6.7]]],
  [50, 'Brandenburg und Berlin', [[52.5, 13.4], [52.3, 12.6], [51.8, 14.2]]],
  [61, 'Sachsen-Anhalt: Tiefland', [[52.1, 11.7], [51.5, 12.0]]],
  [62, 'Sachsen-Anhalt: Harz', [[51.7, 10.9]]],
  [71, 'Thüringen: Tiefland', [[51.1, 11.0]]],
  [72, 'Thüringen: Mittelgebirge', [[50.6, 10.8], [50.5, 11.8]]],
  [81, 'Sachsen: Tiefland', [[51.3, 12.4], [51.2, 13.8]]],
  [82, 'Sachsen: Mittelgebirge', [[50.6, 12.9], [50.6, 13.9]]],
  [91, 'Hessen: Nordhessen und Mittelgebirge', [[51.2, 9.4], [50.6, 9.4]]],
  [92, 'Hessen: Rhein-Main', [[50.1, 8.7], [49.8, 8.6]]],
  [101, 'Rheinland-Pfalz: Rhein, Pfalz, Nahe und Mosel', [[49.9, 8.2], [49.3, 8.2], [49.9, 7.0]]],
  [102, 'Rheinland-Pfalz: Mittelgebirge', [[50.4, 7.5], [49.6, 7.4]]],
  [103, 'Saarland', [[49.4, 6.9]]],
  [111, 'Baden-Württemberg: Oberrhein und unteres Neckartal', [[49.3, 8.6], [48.5, 7.9], [47.9, 7.7]]],
  [112, 'Baden-Württemberg: Hohenlohe, mittlerer Neckar, Oberschwaben', [[49.2, 9.7], [48.8, 9.2], [48.0, 9.6]]],
  [113, 'Baden-Württemberg: Mittelgebirge', [[48.2, 8.2], [48.4, 9.3]]],
  [121, 'Bayern: Allgäu, Oberbayern, Bayerischer Wald', [[47.8, 11.6], [47.7, 10.4], [48.0, 12.5], [48.9, 13.4]]],
  [122, 'Bayern: Donauniederungen', [[48.75, 11.6], [48.8, 12.7], [48.5, 10.5]]],
  [123, 'Bayern: nördlich der Donau', [[49.4, 11.1], [49.8, 12.0], [49.2, 12.3]]],
  [124, 'Bayern: Mainfranken', [[49.85, 10.0], [50.1, 9.7]]]
];
const POLLEN_NAMES = {Hasel: 'Hasel', Erle: 'Erle', Esche: 'Esche', Birke: 'Birke', Graeser: 'Gräser', Roggen: 'Roggen', Beifuss: 'Beifuß', Ambrosia: 'Ambrosia'};
const PLEVEL = {'0': [0, 'keine', '#cfd8e3'], '0-1': [.5, 'keine–gering', '#d6eda8'], '1': [1, 'gering', '#ffe14d'], '1-2': [1.5, 'gering–mittel', '#ffbe3d'],
  '2': [2, 'mittel', '#ff9a1f'], '2-3': [2.5, 'mittel–hoch', '#f2612e'], '3': [3, 'hoch', '#d8001d']};
// Open-Meteo: Körner je m³ → Stufe 0–3 (eigene Anhaltswerte, keine amtliche Einteilung)
const OM_POLLEN = [['birch_pollen', 'Birke', [1, 10, 100]], ['alder_pollen', 'Erle', [1, 10, 100]], ['grass_pollen', 'Gräser', [1, 10, 50]],
  ['mugwort_pollen', 'Beifuß', [1, 6, 30]], ['ragweed_pollen', 'Ambrosia', [1, 6, 30]], ['olive_pollen', 'Olive', [1, 10, 100]]];
let pollen = null;   // {key, src:'dwd'|'om', ...}

function inGermany(l){ return l.lat > 47.2 && l.lat < 55.1 && l.lon > 5.8 && l.lon < 15.1; }
function guessRegion(l){
  let best = null, bd = 1e9;
  POLLEN_REGIONS.forEach(([id, , pts]) => pts.forEach(([a, b]) => {
    const d = (a - l.lat) ** 2 + ((b - l.lon) * Math.cos(l.lat * Math.PI / 180)) ** 2;
    if(d < bd){ bd = d; best = id; }
  }));
  return best;
}
const regionName = id => POLLEN_REGIONS.find(r => r[0] === id)?.[1] || '';

async function loadPollen(force = false){
  const loc = curLoc(); if(!loc) return;
  const key = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`;
  if(!force && pollen && pollen.key === key && Date.now() - pollen.at < 3 * 3600e3) return renderPollen();
  if(loadPollen.busy === key) return;
  loadPollen.busy = key;
  try{ await loadPollenNow(loc, key, force); }finally{ loadPollen.busy = null; }
}
async function loadPollenNow(loc, key, force){
  const choice = store.get('wx.pollenRegion', 'auto');
  // Bright Sky kennt keine Warnregion = Ort liegt nicht in Deutschland
  const abroad = alerts && alerts.key === key && !alerts.error && !alerts.loc;
  const region = choice !== 'auto' ? +choice : inGermany(loc) && !abroad ? guessRegion(loc) : null;
  let res = null;
  if(region){
    try{
      let file = store.get('wx.pollenFile', null);
      if(force || !file || Date.now() - file.at > 3 * 3600e3){
        const r = await fetch(POLLEN_URL, {cache: 'no-store'});
        if(!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        file = {at: Date.now(), last: j.last_update, content: j.content.map(c => ({id: c.partregion_id === -1 ? c.region_id : c.partregion_id, p: c.Pollen}))};
        store.set('wx.pollenFile', file);
      }
      const entry = file.content.find(c => c.id === region);
      if(entry) res = {src: 'dwd', region, auto: choice === 'auto', last: file.last, pollen: entry.p};
    }catch{ /* weiter mit Open-Meteo */ }
  }
  if(!res){
    try{
      const vars = OM_POLLEN.map(p => p[0]).join(',');
      const u = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
      u.search = new URLSearchParams({latitude: loc.lat, longitude: loc.lon, timezone: 'auto', hourly: vars, forecast_days: 4});
      const r = await fetch(u); if(!r.ok) throw new Error('HTTP ' + r.status);
      const h = (await r.json()).hourly;
      const days = [...new Set(h.time.map(t => t.slice(0, 10)))].slice(0, 4);
      const types = OM_POLLEN.map(([k, name, th]) => ({name, th, max: days.map(d => {
        let m = null; h.time.forEach((t, i) => { if(t.startsWith(d) && h[k]?.[i] != null) m = Math.max(m ?? 0, h[k][i]); }); return m; })}));
      res = {src: 'om', days, types, region, dwdFailed: !!region};
    }catch{ res = {src: 'none', region}; }
  }
  pollen = {key, at: Date.now(), ...res};
  if(data) render(data); else renderPollen();   // auch die Zusammenfassung oben aktualisieren
}
// Tage des DWD-Index relativ zu heute (die Datei kann von gestern sein)
function dwdDays(){
  const fileDay = (pollen.last || '').slice(0, 10);
  const today = ymd(new Date());
  const off = /^\d{4}-\d\d-\d\d$/.test(fileDay) ? Math.round((dateOf(today) - dateOf(fileDay)) / 864e5) : 0;
  return [['today', 0], ['tomorrow', 1], ['dayafter_to', 2]].map(([k, n]) => ({k, rel: n - off})).filter(d => d.rel >= 0);
}
const relName = n => n === 0 ? 'Heute' : n === 1 ? 'Morgen' : WD[(new Date().getDay() + n) % 7];
const omLevel = (v, th) => v == null ? null : v < th[0] ? '0' : v < th[1] ? '1' : v < th[2] ? '2' : '3';
// Zeilen einheitlich: [{name, cells:[{lvl:'0'..'3'|null, raw}]}], Spalten: Tagesnamen
function pollenRows(){
  if(pollen?.src === 'dwd'){
    const ds = dwdDays();
    return {cols: ds.map(d => relName(d.rel)), rows: Object.keys(POLLEN_NAMES).filter(k => pollen.pollen?.[k]).map(k => ({
      name: POLLEN_NAMES[k], cells: ds.map(d => { const v = pollen.pollen[k][d.k]; return {lvl: PLEVEL[v] ? v : null}; })}))};
  }
  if(pollen?.src === 'om'){
    const today = ymd(new Date());
    const idx = pollen.days.map((d, i) => [d, i]).filter(([d]) => d >= today);
    return {cols: idx.map(([d]) => relName(Math.round((dateOf(d) - dateOf(today)) / 864e5))), rows: pollen.types.map(t => ({
      name: t.name, cells: idx.map(([, i]) => ({lvl: omLevel(t.max[i], t.th), raw: t.max[i]}))}))};
  }
  return {cols: [], rows: []};
}
function renderPollen(){
  const box = $('pollenBody'); if(!box) return;
  if(!pollen){ box.innerHTML = '<p class="hint">Lade Pollenflug …</p>'; return; }
  const {cols, rows} = pollenRows();
  const active = rows.filter(r => r.cells.some(c => c.lvl && PLEVEL[c.lvl][0] > 0));
  const quiet = rows.filter(r => !active.includes(r));
  const chip = c => { if(!c.lvl) return '<td class="pl-none">–</td>'; const [, t, col] = PLEVEL[c.lvl];
    return `<td><span class="pl" style="--pc:${col}" title="${t}${c.raw != null ? ', ' + Math.round(c.raw) + ' Körner/m³' : ''}">${t}</span></td>`; };
  let html = '';
  if(pollen.src === 'none' || !rows.length){
    html = '<p class="hint">Pollenflug gerade nicht verfügbar.</p>';
  }else{
    html += active.length
      ? `<div class="scroll"><table class="pollen-table"><thead><tr><th></th>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${active.map(r => `<tr><th>${r.name}</th>${r.cells.map(chip).join('')}</tr>`).join('')}</tbody></table></div>`
      : '<p class="pollen-calm">Derzeit keine Pollenbelastung.</p>';
    if(quiet.length && active.length) html += `<p class="hint">Keine Belastung: ${quiet.map(r => r.name).join(', ')}.</p>`;
    else if(quiet.length) html += `<p class="hint">Geprüft: ${quiet.map(r => r.name).join(', ')}.</p>`;
  }
  // Quelle und Region
  const opts = `<option value="auto">automatisch${pollen.region && store.get('wx.pollenRegion', 'auto') === 'auto' ? ' (' + esc(regionName(pollen.region)) + ')' : ''}</option>` +
    POLLEN_REGIONS.map(([id, n]) => `<option value="${id}" ${String(store.get('wx.pollenRegion', 'auto')) === String(id) ? 'selected' : ''}>${esc(n)}</option>`).join('');
  html += `<label class="pollen-region">Region des DWD-Pollenindex <select id="pollenRegion">${opts}</select></label>`;
  html += `<p class="hint">${pollen.src === 'dwd'
    ? `Quelle: Pollenflug-Gefahrenindex des Deutschen Wetterdienstes für „${esc(regionName(pollen.region))}“, Stand ${esc(pollen.last || '')}. Der DWD aktualisiert ihn einmal täglich gegen 11 Uhr${dwdDays().length < 3 ? '; freitags gibt es keinen Wert für übermorgen' : ''}.`
    : pollen.src === 'om'
      ? `Quelle: Open-Meteo, Pollenmodell des europäischen Copernicus-Atmosphärendienstes (CAMS), Höchstwert je Tag. Stufen sind eigene Anhaltswerte aus Körnern je m³, keine amtliche Einteilung.${pollen.dwdFailed ? ' (Der DWD-Index war gerade nicht erreichbar.)' : ''}`
      : ''}</p>`;
  box.innerHTML = html;
  renderTiles();
}
// für die Zusammenfassung oben: stärkste Belastung heute
function pollenToday(){
  if(!pollen) return null;
  const {rows} = pollenRows();
  let best = null;
  rows.forEach(r => { const c = r.cells[0]; if(c?.lvl && PLEVEL[c.lvl][0] >= 1.5 && (!best || PLEVEL[c.lvl][0] > PLEVEL[best.lvl][0])) best = {name: r.name, lvl: c.lvl}; });
  return best;
}
$('pollenBody').addEventListener('change', e => {
  if(e.target.id !== 'pollenRegion') return;
  store.set('wx.pollenRegion', e.target.value);
  loadPollen(true);
});

/* ================= Bedienleiste unten (App-Modus) ================= */
$('dock').addEventListener('click', e => {
  const v = e.target.closest('[data-view]'); if(v){ if(v.dataset.view === view) window.scrollTo({top: 0, behavior: 'smooth'}); else showView(v.dataset.view); return; }
  const b = e.target.closest('[data-go]'); if(b) $(b.dataset.go).click();
});

/* ================= Zusatz-Daten: Regen-Ansage, Winter, Details, Aktivitäten ================= */
// Eine weitere Open-Meteo-Abfrage (Standard-Modellmix, in Mitteleuropa ICON-D2 des DWD) plus Luftqualität (CAMS).
const EX_H = 'temperature_2m,apparent_temperature,precipitation,rain,snowfall,snow_depth,freezing_level_height,soil_temperature_0cm,cape,lightning_potential,visibility,dew_point_2m,relative_humidity_2m,pressure_msl,weather_code';
let extra = null, extraBusy = false, wxView = null;
const exKey = loc => `${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}`;
const exOk = () => { const l = curLoc(); return l && extra && extra.key === exKey(l) ? extra : null; };
const hm = t => t.slice(11, 16);
const sumR = (arr, a, b) => { let s = 0; for(let i = a; i <= b && i < arr.length; i++) if(arr[i] != null) s += arr[i]; return s; };
const nowIdxOf = (times, off) => { const k = localNowKey(off); const i = times.findIndex(t => t.slice(0, 13) === k); return i < 0 ? 0 : i; };
async function fetchJSON(url, params){
  const u = new URL(url); u.search = new URLSearchParams(params);
  const r = await fetch(u); if(!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function loadExtra(force){
  const loc = curLoc(); if(!loc) return;
  const key = exKey(loc);
  const c = store.get('wx.extra.' + key, null);
  if(c && (!extra || extra.key !== key)){ extra = c; renderExtras(); }
  if(!force && c && Date.now() - c.at < 10 * 60e3) return;
  if(extraBusy) return;
  extraBusy = true;
  try{
    const ll = {latitude: loc.lat, longitude: loc.lon, timezone: 'auto'};
    const [fc, aq] = await Promise.all([
      fetchJSON('https://api.open-meteo.com/v1/forecast', {...ll, minutely_15: 'precipitation,snowfall', past_minutely_15: 2, forecast_minutely_15: 24,
        hourly: EX_H, daily: 'daylight_duration,sunrise,sunset', past_days: 1, forecast_days: 4}),
      fetchJSON('https://air-quality-api.open-meteo.com/v1/air-quality', {...ll, hourly: 'european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide', forecast_days: 4}).catch(() => null)
    ]);
    const x = {key, at: Date.now(), off: fc.utc_offset_seconds || 0, elev: fc.elevation, m15: fc.minutely_15 || null, h: fc.hourly, d: fc.daily, aq: aq?.hourly || null};
    try{ Object.keys(localStorage).filter(k => k.startsWith('wx.extra.') && k !== 'wx.extra.' + key)
      .forEach(k => { if(Date.now() - (store.get(k, {}).at || 0) > 2 * 864e5) localStorage.removeItem(k); }); }catch{}
    store.set('wx.extra.' + key, x);
    if(exKey(curLoc()) === key){ extra = x; renderExtras(); }
  }catch{ renderExtras(); }
  finally{
    extraBusy = false;
    if(curLoc() && exKey(curLoc()) !== key) loadExtra();
  }
}

function renderExtras(){
  const run = f => { try{ f(); }catch(e){ console.error(e); } };
  run(renderNowcast); run(renderWear); run(renderWinter); run(renderDetails); run(renderActs); run(renderTiles);
}

/* ----- 1. Regen-Ansage auf die Viertelstunde ----- */
const intens = mmh => mmh < 0.5 ? 'leicht' : mmh < 2.5 ? 'mäßig' : mmh < 10 ? 'kräftig' : 'sehr kräftig';
function nowcastText(x){
  const T = x.m15.time, P = x.m15.precipitation || [], S = x.m15.snowfall || [];
  const nowS = new Date(Date.now() + x.off * 1000).toISOString().slice(0, 16);
  let i0 = -1; T.forEach((t, i) => { if(t <= nowS) i0 = i; });
  if(i0 < 0) i0 = 0;
  const last = Math.min(T.length - 1, i0 + 16);   // 4 Stunden
  const wet = i => (P[i] ?? 0) >= 0.05;            // ab etwa 0,2 mm pro Stunde
  const dry2 = i => !wet(i) && (i + 1 > last || !wet(i + 1));
  const kind = (a, b) => { let s = 0, p = 0; for(let i = a; i <= b; i++){ s += S[i] ?? 0; p += P[i] ?? 0; } return s * 0.7 > p * 0.5 && s > 0 ? 'Schnee' : 'Regen'; };
  const maxRate = (a, b) => { let m = 0; for(let i = a; i <= b; i++) m = Math.max(m, (P[i] ?? 0) * 4); return m; };
  const mins = i => Math.max(0, Math.round((Date.parse(T[i]) - Date.parse(nowS)) / 60e3 / 5) * 5);
  let txt;
  if(wet(i0)){
    let k = i0 + 1; while(k <= last && !dry2(k)) k++;
    const end = Math.min(k, last), kd = kind(i0, end - 1 < i0 ? i0 : end - 1), it = intens(maxRate(i0, end));
    txt = k <= last ? `${kd} (${it}) hört gegen ${hm(T[k])} Uhr auf.` : `${kd} (${it}) hält mindestens bis ${hm(T[last])} Uhr an.`;
  }else{
    let k = i0 + 1; while(k <= last && !wet(k)) k++;
    if(k > last) txt = 'Die nächsten 4 Stunden bleibt es trocken.';
    else{
      let e = k + 1; while(e <= last && !dry2(e)) e++;
      const kd = kind(k, Math.min(e, last)), it = intens(maxRate(k, Math.min(e, last)));
      const m = mins(k), dur = e <= last ? Math.round((Date.parse(T[e]) - Date.parse(T[k])) / 60e3) : null;
      txt = `${kd} (${it}) ab etwa ${hm(T[k])} Uhr${m <= 90 ? `, in ${m} Minuten` : ''}` + (dur ? `, dauert etwa ${dur >= 90 ? fmt1(dur / 60).replace(',0', '') + ' Stunden' : dur + ' Minuten'}.` : ', danach länger anhaltend.');
    }
  }
  return {txt, i0, last, T, P, S};
}
function renderNowcast(){
  const el = $('nowcast'), x = exOk();
  if(!x?.m15?.time){ el.hidden = true; return; }
  const {txt, i0, last, T, P, S} = nowcastText(x);
  if(!P.slice(i0, last + 1).some(v => (v ?? 0) >= 0.05)){ el.hidden = true; return; }
  const n = last - i0 + 1, bw = 100 / n;
  const mx = Math.max(1, ...P.slice(i0, last + 1).map(v => (v ?? 0) * 4));
  let bars = '';
  for(let i = i0; i <= last; i++){
    const v = (P[i] ?? 0) * 4, h = v <= 0 ? 0 : Math.max(2, v / mx * 22);
    if(h) bars += `<rect x="${((i - i0) * bw + bw * .15).toFixed(2)}" y="${24 - h}" width="${(bw * .7).toFixed(2)}" height="${h}" rx="1" fill="${(S[i] ?? 0) > 0 ? '#e8f2ff' : '#8fc3ff'}"/>`;
  }
  const lbl = [0, 4, 8, 12, 16].filter(k => i0 + k <= last).map(k => `<span style="left:${(k * bw).toFixed(1)}%">${k ? '+' + k / 4 + ' h' : 'jetzt'}</span>`).join('');
  el.innerHTML = `<div class="nc-txt">${esc(txt)}</div><svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="24" x2="100" y2="24" stroke="rgba(255,255,255,.35)" stroke-width=".6"/>${bars}</svg><div class="nc-lbl">${lbl}</div>`;
  el.hidden = false;
}

/* ----- 10. Was ziehe ich an? ----- */
function renderWear(){
  const el = $('wear');
  if(!wxView){ el.hidden = true; return; }
  const {d, i0} = wxView, n = Math.min(8, d.times.length - i0);
  const H = []; for(let k = 0; k < n; k++){ const s = hourStats(d, i0 + k); H.push({...s, pr: rainP(d, i0 + k, s), uv: d.uv?.h?.[i0 + k], t0: d.times[i0 + k]}); }
  const feel = H.map(h => h.feel ?? h.t).filter(v => v != null);
  if(!feel.length){ el.hidden = true; TILES.wear = null; return; }
  const fmin = Math.min(...feel);
  const parts = [fmin < -5 ? 'dicke Winterjacke, Mütze, Schal und Handschuhe' : fmin < 3 ? 'Winterjacke, Mütze und Handschuhe' : fmin < 9 ? 'warme Jacke' :
    fmin < 14 ? 'leichte Jacke oder Pullover' : fmin < 19 ? 'Pullover oder Langarm' : fmin < 24 ? 'T-Shirt, für später eine dünne Jacke' : 'luftig: T-Shirt und kurze Hose'];
  const wetH = H.find(h => (h.pr ?? 0) >= .5 || (h.p ?? 0) >= .3);
  const windy = Math.max(...H.map(h => h.gust ?? 0)) >= 45;
  const snowy = H.some(h => (h.snow ?? 0) > .1);
  if(wetH) parts.push(`${windy ? 'Regenjacke (für den Schirm zu windig)' : 'Regenschirm oder Regenjacke'}, ${wetH === H[0] ? 'jetzt schon' : 'ab ' + hm(wetH.t0) + ' Uhr'}`);
  else if(windy) parts.push('winddichte Jacke');
  if(snowy) parts.push('wasserfeste Schuhe');
  if(Math.max(...H.map(h => h.uv ?? 0)) >= 5) parts.push('Sonnenbrille und Sonnencreme');
  el.innerHTML = `<b>Anziehen:</b> ${esc(parts.join(' · '))}`;
  const up = t => t[0].toUpperCase() + t.slice(1);
  TILES.wear = {label: 'Anziehen', value: up(parts[0]), sub: parts.slice(1).join(' · '), col: '#8a7cf0',
    html: `<ul class="wear-list">${parts.map(x => `<li>${esc(up(x))}</li>`).join('')}</ul><p class="hint">Nach der gefühlten Temperatur, Regen, Wind und UV der nächsten 8 Stunden.</p>`};
  const gmax = Math.max(...H.map(h => h.gust ?? 0));
  TILES.wind = gmax >= 50 ? {label: 'Wind', value: `Böen bis ${r0(gmax)} km/h`, sub: 'in den nächsten 8 Stunden', col: '#8a5cf6', tab: 'wind'} : null;
  el.hidden = false;
}

/* ----- 2. Winter: Schnee und Glätte ----- */
function renderWinter(){
  const box = $('winterBody'), x = exOk();
  if(!x?.h?.time){ box.innerHTML = '<p class="hint">Lade Schnee- und Glättedaten …</p>'; return; }
  const H = x.h, i0 = nowIdxOf(H.time, x.off), end = Math.min(H.time.length - 1, i0 + 72);
  const T = H.temperature_2m, tMin = Math.min(...T.slice(i0, end + 1).filter(v => v != null));
  const depth = (H.snow_depth?.[i0] ?? 0) * 100;
  const sn24 = sumR(H.snowfall || [], i0 + 1, i0 + 24), sn72 = sumR(H.snowfall || [], i0 + 1, end);
  const relevant = sn72 >= .1 || depth >= .5 || tMin <= 3;
  if(!relevant){ TILES.winter = null; box.innerHTML = `<p class="ok-line">Kein Schnee und keine Glätte in Sicht: In den nächsten 3 Tagen bleibt es über ${r0(tMin)}°.</p>`; return; }
  // Neuschnee je Tag
  const today = H.time[i0].slice(0, 10), perDay = new Map();
  for(let i = i0 + 1; i <= end; i++){ const dd = H.time[i].slice(0, 10); perDay.set(dd, (perDay.get(dd) || 0) + (H.snowfall?.[i] ?? 0)); }
  const dayCells = [...perDay].slice(0, 4).map(([dd, v]) => `<div class="xtile"><span>${dd === today ? 'Rest heute' : dayName(dd, today) + ' ' + dayShort(dd)}</span><b>${v >= .5 ? r0(v) + ' cm' : v >= .1 ? '< 1 cm' : '–'}</b><small>Neuschnee</small></div>`).join('');
  // Schneefallgrenze, wenn Niederschlag fällt (Faustregel: rund 300 m unter der Nullgradgrenze)
  const sl = [];
  for(let i = i0; i <= Math.min(end, i0 + 48); i++) if((H.precipitation?.[i] ?? 0) >= .1 && H.freezing_level_height?.[i] != null) sl.push(Math.max(0, H.freezing_level_height[i] - 300));
  const elev = x.elev ?? null;
  let slTxt = '';
  if(sl.length){
    const a = Math.round(Math.min(...sl) / 50) * 50, b = Math.round(Math.max(...sl) / 50) * 50;
    slTxt = `Schneefallgrenze bei Niederschlag in den nächsten 48 Stunden: ${a === b ? 'etwa ' + a : a + '–' + b} m` + (elev != null ? ` (Ort: ${r0(elev)} m${Math.min(...sl) <= elev + 100 ? ', also Schnee oder Schneeregen möglich' : ', also eher Regen'}).` : '.');
  }
  // Glätte: Stunden einstufen und zu Zeiträumen zusammenfassen
  const lvl = [];
  for(let i = i0; i <= Math.min(end, i0 + 48); i++){
    const t = T[i], soil = H.soil_temperature_0cm?.[i] ?? t, rain = H.rain?.[i] ?? 0, sn = H.snowfall?.[i] ?? 0, code = H.weather_code?.[i];
    const prev = sumR(H.precipitation || [], Math.max(0, i - 6), i - 1), rh = H.relative_humidity_2m?.[i] ?? 0;
    let L = null;
    if([56, 57, 66, 67].includes(code) || (rain >= .1 && (t <= 0 || soil <= -.5))) L = {k: 3, t: 'Glatteis durch gefrierenden Regen'};
    else if(sn >= .1 && t <= 1.5) L = {k: 2, t: 'Schneeglätte'};
    else if(soil <= .5 && t <= 1 && prev >= .3) L = {k: 1, t: 'überfrierende Nässe'};
    else if(t <= 0 && soil <= 0 && rh >= 95) L = {k: 1, t: 'Reifglätte'};
    lvl.push(L ? {...L, i, soil} : null);
  }
  const per = [];
  lvl.forEach(L => { if(!L) return; const p = per.at(-1); if(p && p.t === L.t && L.i - p.b <= 2){ p.b = L.i; p.soil = Math.min(p.soil, L.soil); } else per.push({...L, a: L.i, b: L.i}); });
  const COL = {1: '#e6b800', 2: '#ff9a1f', 3: '#e5342b'};
  const span = p => { const a = H.time[p.a], b = H.time[Math.min(p.b + 1, H.time.length - 1)];
    return `${dayName(a.slice(0, 10), today)} ${a.slice(11, 13)}–${a.slice(0, 10) === b.slice(0, 10) || b.slice(11, 13) === '00' ? '' : dayName(b.slice(0, 10), today) + ' '}${b.slice(11, 13)} Uhr`; };
  const list = per.slice(0, 6).map(p => `<li><i style="background:${COL[p.k]}"></i><b>${span(p)}</b> ${p.t}${p.k === 1 ? ` (Boden ${r0(p.soil)}°)` : ''}</li>`).join('');
  TILES.winter = per.length ? {label: 'Glätte', value: per[0].t[0].toUpperCase() + per[0].t.slice(1), sub: span(per[0]), col: COL[per[0].k]}
    : sn72 >= .5 ? {label: 'Schnee', value: `${r0(sn72)} cm Neuschnee`, sub: 'in den nächsten 3 Tagen', col: '#7c8db0'}
    : depth >= .5 ? {label: 'Schnee', value: `${r0(depth)} cm liegen`, sub: 'Schneehöhe (Modellwert)', col: '#7c8db0'} : null;
  box.innerHTML = `<div class="xgrid"><div class="xtile"><span>Schneehöhe jetzt</span><b>${depth >= .5 ? r0(depth) + ' cm' : '–'}</b><small>Modellwert</small></div>${dayCells}</div>
    ${slTxt ? `<p class="xline">${slTxt}</p>` : ''}
    <h3 class="hist-h">Glätte in den nächsten 48 Stunden</h3>
    ${list ? `<ul class="glaette">${list}</ul>` : '<p class="ok-line">Keine Glätte erwartet.</p>'}
    <p class="hint">Eigene Abschätzung aus Lufttemperatur, Bodentemperatur (Modellwert der obersten Bodenschicht), Niederschlag und Luftfeuchte. Amtliche Glättewarnungen des DWD stehen oben in der Warnbox. Schneefallgrenze nach der Faustregel „rund 300 m unter der Nullgradgrenze“.</p>`;
}

/* ----- 4.–8. Details: Luft, Gewitter, Schwüle, Nebel, Luftdruck, Tag und Mond ----- */
const EAQI = [[20, 'gut', '#3fae49'], [40, 'ordentlich', '#9ccc3c'], [60, 'mäßig', '#f2c218'], [80, 'schlecht', '#f28a1f'], [100, 'sehr schlecht', '#e5342b'], [1e9, 'extrem schlecht', '#7d2181']];
const eaqi = v => EAQI.find(e => v <= e[0]);
function moonInfo(date = new Date()){
  const syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
  const age = (((date - ref) / 864e5) % syn + syn) % syn, f = age / syn;
  const names = [[1.85, 'Neumond'], [5.54, 'zunehmende Sichel'], [9.23, 'erstes Viertel'], [12.92, 'zunehmender Mond'], [16.61, 'Vollmond'], [20.3, 'abnehmender Mond'], [23.99, 'letztes Viertel'], [27.68, 'abnehmende Sichel'], [99, 'Neumond']];
  return {f, illum: (1 - Math.cos(2 * Math.PI * f)) / 2, name: names.find(n => age < n[0])[1],
    full: new Date(+date + ((syn / 2 - age + syn) % syn) * 864e5), neu: new Date(+date + (syn - age) * 864e5)};
}
function moonSVG(f){
  const r = 11, k = Math.cos(2 * Math.PI * f), rx = Math.abs(k) * r, wax = f < .5;
  const lit = wax ? `M0,${-r} A${r},${r} 0 0 1 0,${r} A${rx},${r} 0 0 ${k > 0 ? 0 : 1} 0,${-r}Z` : `M0,${-r} A${r},${r} 0 0 0 0,${r} A${rx},${r} 0 0 ${k > 0 ? 1 : 0} 0,${-r}Z`;
  return `<svg viewBox="-13 -13 26 26" width="34" height="34" aria-hidden="true"><circle r="${r}" fill="#3a4357"/><path d="${lit}" fill="#f4e9b8"/></svg>`;
}
function renderDetails(){
  const box = $('detailBody'), x = exOk();
  if(!x?.h?.time){ box.innerHTML = '<p class="hint">Lade Details …</p>'; return; }
  const H = x.h, i0 = nowIdxOf(H.time, x.off), today = H.time[i0].slice(0, 10), t = [];
  { const A = x.aq, v = A?.european_aqi?.[nowIdxOf(A.time, x.off)], e = v != null ? eaqi(v) : null;
    TILES.detail = {label: 'Details', value: e ? `Luft ${e[1]}` : 'Luft, Gewitter, Nebel', sub: e ? 'Gewitter, Nebel, Luftdruck, Mond' : 'Luftdruck, Tageslänge, Mond', col: e ? e[2] : '#5b6878'}; }
  // Luftqualität
  if(x.aq?.european_aqi){
    const A = x.aq, j0 = nowIdxOf(A.time, x.off), v = A.european_aqi[j0];
    const dayMax = dd => Math.max(...A.time.map((tt, i) => tt.startsWith(dd) ? A.european_aqi[i] ?? 0 : 0));
    const tom = A.time.find(tt => tt.slice(0, 10) > today)?.slice(0, 10);
    if(v != null){
      const e = eaqi(v), worst = [['Feinstaub PM2.5', A.pm2_5[j0]], ['Feinstaub PM10', A.pm10[j0]], ['Ozon', A.ozone[j0]], ['Stickstoffdioxid', A.nitrogen_dioxide[j0]]];
      t.push(`<div class="xtile"><span>Luftqualität</span><b><i class="dotc" style="background:${e[2]}"></i>${e[1]}</b><small>Index ${r0(v)} · heute bis ${eaqi(dayMax(today))[1]}${tom ? ', morgen bis ' + eaqi(dayMax(tom))[1] : ''}<br>${worst.filter(w => w[1] != null).map(w => `${w[0]} ${r0(w[1])} µg/m³`).join(' · ')}</small></div>`);
    }
  }
  // Gewitter
  {
    const e48 = Math.min(H.time.length - 1, i0 + 48);
    const cape = Math.max(0, ...H.cape.slice(i0, e48 + 1).map(v => v ?? 0));
    const lp = Math.max(0, ...(H.lightning_potential || []).slice(i0, e48 + 1).map(v => v ?? 0));
    let codeTs = 0;
    if(wxView){ const {d} = wxView; for(let k = 0; k < 48 && wxView.i0 + k < d.times.length; k++) codeTs = Math.max(codeTs, ...d.H.weather_code.map(a => (a[wxView.i0 + k] ?? 0) >= 95 ? 1 : 0)); }
    const lvl = codeTs || lp >= 100 ? (cape >= 1000 ? 3 : 2) : cape >= 1000 ? 2 : cape >= 300 ? 1 : 0;
    const W = [['kein Gewitter in Sicht', '#3fae49'], ['einzelne Gewitter nicht ausgeschlossen', '#f2c218'], ['Gewitter möglich', '#f28a1f'], ['Gewitter wahrscheinlich, teils kräftig', '#e5342b']][lvl];
    let when = '';
    if(lvl >= 2){ let best = i0; for(let i = i0; i <= e48; i++) if((H.cape[i] ?? 0) > (H.cape[best] ?? 0)) best = i; when = ` · am ehesten ${dayName(H.time[best].slice(0, 10), today)} gegen ${H.time[best].slice(11, 13)} Uhr`; }
    t.push(`<div class="xtile"><span>Gewitter (48 Std.)</span><b><i class="dotc" style="background:${W[1]}"></i>${W[0]}</b><small>CAPE bis ${r0(cape)} J/kg${when}</small></div>`);
  }
  // Schwüle
  {
    const td = H.dew_point_2m[i0], rh = H.relative_humidity_2m[i0];
    const s = td == null ? '–' : td < 10 ? 'trocken' : td < 16 ? 'angenehm' : td < 18 ? 'leicht schwül' : td < 21 ? 'schwül' : 'sehr drückend';
    t.push(`<div class="xtile"><span>Schwüle</span><b>${s}</b><small>Taupunkt ${r0(td)}° · Luftfeuchte ${r0(rh)} %</small></div>`);
  }
  // Nebel und Sicht
  {
    const e24 = Math.min(H.time.length - 1, i0 + 24), vis = H.visibility || [];
    const v0 = vis[i0], fogI = []; for(let i = i0; i <= e24; i++) if(vis[i] != null && vis[i] < 1000) fogI.push(i);
    const vt = v => v == null ? '–' : v >= 10000 ? 'über 10 km' : v >= 1000 ? r0(v / 1000) + ' km' : r0(v / 10) * 10 + ' m';
    const fog = fogI.length ? `Nebel möglich ${dayName(H.time[fogI[0]].slice(0, 10), today)} ${H.time[fogI[0]].slice(11, 13)}–${String((+H.time[fogI.at(-1)].slice(11, 13) + 1) % 24).padStart(2, '0')} Uhr` : 'kein Nebel erwartet (24 Std.)';
    t.push(`<div class="xtile"><span>Sicht</span><b>${vt(v0)}</b><small>${fog}</small></div>`);
  }
  // Luftdruck
  {
    const P = H.pressure_msl, p0 = P[i0], p3 = P[i0 - 3], pm24 = P[i0 - 24], pp24 = P[Math.min(P.length - 1, i0 + 24)];
    const d3 = p0 != null && p3 != null ? p0 - p3 : null, d24 = p0 != null && pm24 != null ? p0 - pm24 : null;
    const trend = d3 == null ? '' : d3 <= -3 ? 'fällt stark' : d3 <= -1 ? 'fällt' : d3 >= 3 ? 'steigt stark' : d3 >= 1 ? 'steigt' : 'gleichbleibend';
    const bio = (d24 != null && Math.abs(d24) >= 8) || (d3 != null && Math.abs(d3) >= 3) ? 'Rascher Druckwechsel: Wetterfühlige spüren das oft (Kopfschmerz, Kreislauf).' : 'Ruhiger Druckverlauf.';
    const a = Math.max(0, i0 - 24), b = Math.min(P.length - 1, i0 + 24), seg = P.slice(a, b + 1);
    const vv = seg.filter(v => v != null), lo = Math.min(...vv), hi = Math.max(...vv);
    const pts = seg.map((v, k) => v == null ? null : `${(k / (seg.length - 1) * 100).toFixed(1)},${(26 - (v - lo) / (hi - lo || 1) * 22).toFixed(1)}`).filter(Boolean).join(' ');
    const xn = ((i0 - a) / (seg.length - 1) * 100).toFixed(1);
    t.push(`<div class="xtile"><span>Luftdruck</span><b>${r0(p0)} hPa <em>${trend}</em></b><svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><line x1="${xn}" y1="0" x2="${xn}" y2="28" stroke="currentColor" opacity=".3"/><polyline points="${pts}" fill="none" stroke="var(--rain)" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg><small>${d24 != null ? `${d24 > 0 ? '+' : ''}${fmt1(d24)} hPa in 24 Std., morgen ${r0(pp24)} hPa. ` : ''}${bio}</small></div>`);
  }
  // Tag und Mond
  {
    const D = x.d, j = D?.time?.indexOf(today) ?? -1;
    if(j >= 0){
      const dl = D.daylight_duration[j], dly = D.daylight_duration[j - 1], diff = dl != null && dly != null ? Math.round((dl - dly) / 60) : null;
      const hmD = s => `${Math.floor(s / 3600)} Std. ${String(Math.round(s % 3600 / 60)).padStart(2, '0')} Min.`;
      t.push(`<div class="xtile"><span>Tageslänge</span><b>${hmD(dl)}</b><small>${diff != null ? (diff === 0 ? 'gleich lang wie gestern' : `${Math.abs(diff)} Min. ${diff > 0 ? 'länger' : 'kürzer'} als gestern`) + ' · ' : ''}Sonne ${hm(D.sunrise[j])}–${hm(D.sunset[j])} Uhr</small></div>`);
    }
    const m = moonInfo(), df = dt => dt.toLocaleDateString('de-DE', {weekday: 'short', day: 'numeric', month: 'numeric'});
    t.push(`<div class="xtile"><span>Mond</span><b class="moon">${moonSVG(m.f)}${m.name}</b><small>${r0(m.illum * 100)} % beleuchtet · Vollmond etwa ${df(m.full)}, Neumond etwa ${df(m.neu)}</small></div>`);
  }
  box.innerHTML = `<div class="xgrid">${t.join('')}</div><p class="hint">Quellen: Open-Meteo (Modellmix, in Mitteleuropa vor allem ICON des DWD); Luftqualität aus dem europäischen Copernicus-Dienst CAMS, Stufen nach dem Europäischen Luftqualitätsindex. CAPE = Energie, die aufsteigende Luft für Gewitter freisetzen kann. Mondphasen aus der mittleren Mondbahn berechnet (± 1 Tag).</p>`;
}

/* ----- 9. Aktivitäts-Ampeln ----- */
const ACTS = [
  {n: 'Radfahren', dark: 2, h: [7, 20], f: h => h.pr >= .5 || h.p >= .3 || h.gust >= 50 || h.feel < -3 ? 0 : h.pr < .25 && h.p < .1 && h.wind < 22 && h.gust < 40 && h.t >= 8 && h.t <= 28 ? 2 : 1},
  {n: 'Joggen', dark: 2, h: [6, 21], f: h => h.p >= 1 || h.t > 30 || h.feel < -10 || h.gust >= 60 ? 0 : h.pr < .3 && h.t >= 3 && h.t <= 22 && (h.uv ?? 0) < 6 ? 2 : 1},
  {n: 'Spaziergang', s: 'Spazieren', dark: 2, h: [8, 20], f: h => h.p >= 1.5 || h.gust >= 60 || h.feel < -12 ? 0 : h.pr < .3 && h.feel >= 0 && h.t <= 27 ? 2 : 1},
  {n: 'Wäsche draußen', s: 'Wäsche', dark: 1, h: [8, 17], f: (h, nx) => h.t < 5 || nx.some(z => z.pr >= .4 || z.p >= .1) ? 0 : h.t >= 12 && h.rh < 75 && nx.every(z => z.pr < .2) ? 2 : 1},
  {n: 'Grillen', h: [16, 21], f: h => h.pr >= .4 || h.p >= .1 || h.t < 8 || h.gust >= 45 ? 0 : h.t >= 16 && h.pr < .2 ? 2 : 1},
  {n: 'Gartenarbeit', s: 'Garten', dark: 1, h: [8, 19], f: h => h.p >= .3 || h.pr >= .5 || h.t < 3 || h.t > 31 ? 0 : h.t >= 8 && h.t <= 25 && h.pr < .25 && h.wind < 30 ? 2 : 1}
];
let actDay = 0;
function renderActs(){
  const box = $('actBody');
  if(!wxView){ box.innerHTML = ''; return; }
  const {d, i0} = wxView, today = d.times[i0].slice(0, 10);
  const HS = new Map();
  const hs = i => { if(!HS.has(i)){ const s = hourStats(d, i); HS.set(i, {...s, pr: rainP(d, i, s), uv: d.uv?.h?.[i], feel: s.feel ?? s.t, gust: s.gust ?? 0, wind: s.wind ?? 0, rh: s.rh ?? 70}); } return HS.get(i); };
  const days = [...new Set(d.times.slice(i0).map(t => t.slice(0, 10)))].slice(0, 3);
  if(actDay >= days.length) actDay = 0;
  const dd = days[actDay], H0 = 6, H1 = 21;
  const COL = ['var(--a0)', 'var(--a1)', 'var(--a2)'];
  const calc = (a, dd) => {
    const hourIdx = {}; d.times.forEach((t, i) => { if(t.startsWith(dd)) hourIdx[+t.slice(11, 13)] = i; });
    const sc = {};
    for(let hr = a.h[0]; hr <= a.h[1]; hr++){
      const i = hourIdx[hr]; if(i == null || i < i0) continue;
      const h = hs(i); if(h.t == null) continue;
      const nx = []; for(let k = 1; k <= 3 && i + k < d.times.length; k++) nx.push(hs(i + k));
      const v = a.f(h, nx);
      sc[hr] = h.day || !a.dark ? v : a.dark === 2 && v === 2 ? 1 : 0;   // im Dunkeln: Garten und Wäsche nein, Sport nur bei sonst bestem Wetter „geht“
    }
    const run = min => { let best = null, st = null; for(let hr = a.h[0]; hr <= a.h[1]; hr++){ if(sc[hr] != null && sc[hr] >= min){ if(st == null) st = hr; if(!best || hr - st > best[1] - best[0]) best = [st, hr]; } else st = null; } return best && best[1] - best[0] >= 1 ? best : null; };
    const g = run(2), o = g ? null : run(1), w = g || o, lvl = g ? 2 : o ? 1 : 0;
    return {sc, w, lvl};
  };
  { // Kachel: was geht heute (abends: morgen)?
    let k = 0, R = ACTS.map(a => ({a, ...calc(a, days[0])}));
    if(!R.some(r => Object.keys(r.sc).length >= 2) && days[1]){ k = 1; R = ACTS.map(a => ({a, ...calc(a, days[1])})); }
    const G = R.filter(r => r.lvl === 2), Y = R.filter(r => r.lvl === 1), pre = k ? 'Morgen: ' : '';
    const best = G[0] || Y[0];
    TILES.act = {label: 'Aktivitäten', value: pre + (G.length ? G.slice(0, 3).map(r => r.a.s || r.a.n).join(', ') : Y.length ? 'nur mit Abstrichen' : 'eher drinnen bleiben'),
      sub: best ? `beste Zeit ${best.w[0]}–${best.w[1] + 1} Uhr` : 'nichts passt so richtig', col: G.length ? 'var(--a2)' : Y.length ? 'var(--a1)' : 'var(--a0)'};
  }
  const rows = ACTS.map(a => {
    const {sc, w, lvl} = calc(a, dd);
    const cells = [];
    for(let hr = H0; hr <= H1; hr++){
      const inR = hr >= a.h[0] && hr <= a.h[1], v = sc[hr];
      const best = w && hr >= w[0] && hr <= w[1];
      cells.push(!inR ? '<i class="ac-x"></i>' : v == null ? '<i class="ac-past"></i>' : `<i class="${best ? 'ac-best' : ''}" style="background:${COL[v]}"></i>`);
    }
    const txt = w ? `${w[0]}–${w[1] + 1}<small> Uhr</small>` : Object.keys(sc).length ? 'eher nicht' : '–';
    return `<div class="ac-row"><b class="ac-name">${a.s || a.n}</b><span class="ac-cells">${cells.join('')}</span><span class="ac-when" style="--c:${COL[lvl]}">${txt}</span></div>`;
  }).join('');
  const ticks = [];
  for(let hr = H0; hr <= H1; hr += 3) ticks.push(`<span style="left:${((hr - H0 + .5) / (H1 - H0 + 1) * 100).toFixed(2)}%">${hr}</span>`);
  box.innerHTML = `<div class="seg seg-sm ac-days" role="tablist" aria-label="Tag">${days.map((x, k) => `<button role="tab" data-actday="${k}" class="${k === actDay ? 'on' : ''}" aria-selected="${k === actDay}">${x === today ? 'Heute' : dayName(x, today)}</button>`).join('')}</div>
    <div class="ac-grid">
      <div class="ac-row ac-head"><span></span><span class="ac-ticks">${ticks.join('')}</span><span class="ac-when">Beste Zeit</span></div>
      ${rows}
    </div>
    <p class="ac-key"><span><i style="background:var(--a2)"></i>passt</span><span><i style="background:var(--a1)"></i>geht</span><span><i style="background:var(--a0)"></i>eher nicht</span><span><i class="ac-past"></i>vorbei</span></p>
    <p class="hint">Jedes Kästchen ist eine Stunde von 6 bis 21 Uhr. Grün: passendes Wetter. Gelb: geht, mit Abstrichen (kühl, windig oder etwas Regenrisiko). Rot: eher nicht. Berücksichtigt Regen und Regenwahrscheinlichkeit, Temperatur, gefühlte Temperatur, Wind, Böen, UV und Luftfeuchte; Wäsche braucht zusätzlich 3 trockene Stunden danach. Im Dunkeln höchstens Gelb und nur bei sonst bestem Wetter (Garten und Wäsche: Rot). „Beste Zeit“ ist das längste grüne, sonst gelbe Zeitfenster.</p>`;
}
$('actBody').addEventListener('click', e => { const b = e.target.closest('[data-actday]'); if(b){ actDay = +b.dataset.actday; renderActs(); } });

/* ----- 3. Eigene Trefferquote der Modelle am Ort ----- */
let autoW = store.get('wx.autoW', false), LW = null;
const vKey = loc => `wx.verif.${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`;
function recordForecast(raw){
  const loc = curLoc(); if(!loc || !raw?.days) return;
  const today = raw.times[nowIdxOf(raw.times, raw.off)].slice(0, 10);
  const V = store.get(vKey(loc), {f: {}, obs: {}, since: today});
  let changed = false;
  raw.days.forEach((dd, j) => {
    const lead = Math.round((dateOf(dd) - dateOf(today)) / 864e5);
    if(lead < 1 || lead > 3) return;
    V.f[dd] = V.f[dd] || {};
    if(V.f[dd][lead]) return;
    const rec = {};
    raw.models.forEach((id, mi) => {
      const tx = raw.D.temperature_2m_max?.[mi]?.[j], tn = raw.D.temperature_2m_min?.[mi]?.[j], p = raw.D.precipitation_sum?.[mi]?.[j];
      if(tx != null && tn != null) rec[id] = [Math.round(tx * 10) / 10, Math.round(tn * 10) / 10, p == null ? null : Math.round(p * 10) / 10];
    });
    if(Object.keys(rec).length){ V.f[dd][lead] = rec; changed = true; }
  });
  const cut = new Date(dateOf(today) - 120 * 864e5).toISOString().slice(0, 10);
  Object.keys(V.f).forEach(k => { if(k < cut) delete V.f[k]; });
  Object.keys(V.obs).forEach(k => { if(k < cut) delete V.obs[k]; });
  if(changed) store.set(vKey(loc), V);
  loadObs(loc, raw.off);
}
let obsBusy = false;
async function loadObs(loc, off){
  const V = store.get(vKey(loc), null); if(!V) return renderVerify();
  const today = new Date(Date.now() + off * 1000).toISOString().slice(0, 10);
  const need = Object.keys(V.f).filter(dd => dd < today && !V.obs[dd] && (dateOf(today) - dateOf(dd)) / 864e5 <= 9);
  if(!need.length || obsBusy || Date.now() - (V.obsAt || 0) < 3 * 3600e3) return renderVerify();
  obsBusy = true;
  try{
    const from = new Date(Date.now() - 10 * 864e5); from.setUTCHours(0, 0, 0, 0);
    const j = await fetchJSON('https://api.brightsky.dev/weather', {lat: loc.lat, lon: loc.lon, date: from.toISOString(), last_date: new Date().toISOString(), max_dist: 50000});
    const obsSrc = new Map((j.sources || []).filter(s => s.observation_type !== 'forecast').map(s => [s.id, s]));
    const byDay = new Map();
    (j.weather || []).forEach(w => {
      if(!obsSrc.has(w.source_id)) return;
      const dd = new Date(Date.parse(w.timestamp) + off * 1000 - 3600e3).toISOString().slice(0, 10);   // Niederschlag gilt für die Stunde davor
      const e = byDay.get(dd) || {t: [], p: 0, n: 0}; if(w.temperature != null) e.t.push(w.temperature); if(w.precipitation != null){ e.p += w.precipitation; e.n++; } byDay.set(dd, e);
    });
    byDay.forEach((e, dd) => { if(dd < today && e.t.length >= 20) V.obs[dd] = [Math.max(...e.t), Math.min(...e.t), e.n >= 20 ? Math.round(e.p * 10) / 10 : null]; });
    const st = [...obsSrc.values()].sort((a, b) => (a.distance ?? 9e9) - (b.distance ?? 9e9))[0];
    if(st) V.station = `${st.station_name}${st.distance != null ? ` (${r0(st.distance / 1000)} km)` : ''}`;
    V.obsAt = Date.now();
    store.set(vKey(loc), V);
  }catch{}
  finally{ obsBusy = false; renderVerify(); }
}
function verifyStats(V){
  const S = {};
  Object.entries(V.f).forEach(([dd, byLead]) => {
    const o = V.obs[dd]; if(!o) return;
    Object.entries(byLead).forEach(([lead, rec]) => {
      const ids = Object.keys(rec);
      const mean = [0, 1].map(k => ids.reduce((s, id) => s + rec[id][k], 0) / ids.length);
      const pm = ids.map(id => rec[id][2]).filter(v => v != null), mp = pm.length ? pm.reduce((a, b) => a + b, 0) / pm.length : null;
      [...ids.map(id => [id, rec[id]]), ['_mean', [mean[0], mean[1], mp]]].forEach(([id, f]) => {
        const s = S[id] = S[id] || {1: {e: 0, n: 0}, 3: {e: 0, n: 0}, all: {e: 0, n: 0}, hit: 0, hn: 0};
        const err = (Math.abs(f[0] - o[0]) + Math.abs(f[1] - o[1])) / 2;
        s.all.e += err; s.all.n++;
        if(s[lead]){ s[lead].e += err; s[lead].n++; }
        if(+lead === 1 && f[2] != null && o[2] != null){ s.hn++; if((f[2] >= 1) === (o[2] >= 1)) s.hit++; }
      });
    });
  });
  return S;
}
function calcLW(){
  LW = null;
  const loc = curLoc(); if(!loc) return;
  const V = store.get(vKey(loc), null); if(!V) return;
  const S = verifyStats(V), ids = Object.keys(S).filter(id => id !== '_mean' && S[id][1].n >= 10);
  if(ids.length < 2) return;
  const w = {};
  ids.forEach(id => { const s = S[id], m1 = s[1].e / s[1].n, m3 = s[3].n >= 5 ? s[3].e / s[3].n : m1; w[id] = [1 / Math.max(.3, m1) ** 2, 1 / Math.max(.3, m3) ** 2]; });
  [0, 1].forEach(k => { const avg = ids.reduce((s, id) => s + w[id][k], 0) / ids.length; ids.forEach(id => { w[id][k] = Math.min(3, Math.max(.3, w[id][k] / avg)); }); });
  LW = w;
}
function renderVerify(){
  const box = $('verifyBody'), loc = curLoc();
  if(!box || !loc) return;
  const V = store.get(vKey(loc), null);
  calcLW();
  if(!V){ box.innerHTML = '<p class="hint">Startet mit dem nächsten Laden der Vorhersage.</p>'; return; }
  const S = verifyStats(V), name = id => id === '_mean' ? 'Mittel aller Modelle' : MODELS.find(m => m.id === id)?.name || id;
  const days = Object.keys(V.obs).filter(dd => V.f[dd]).length;
  const ids = Object.keys(S).sort((a, b) => (S[a][1].n ? S[a][1].e / S[a][1].n : 99) - (S[b][1].n ? S[b][1].e / S[b][1].n : 99));
  const f1 = (s, k) => s[k].n ? (s[k].e / s[k].n).toFixed(1).replace('.', ',') + '°' : '–';
  const rows = ids.map((id, i) => { const s = S[id]; return `<tr${id === '_mean' ? ' class="mean"' : ''}><td>${id === '_mean' ? '' : i + 1 - (ids.slice(0, i).includes('_mean') ? 1 : 0)}</td><td>${esc(name(id))}</td><td>${f1(s, 1)}</td><td>${f1(s, 3)}</td><td>${s.hn ? r0(s.hit / s.hn * 100) + ' %' : '–'}</td><td>${s[1].n}</td></tr>`; }).join('');
  const can = !!LW;
  // Klartext über der Tabelle: das Modell auf Platz 1
  const top = ids.find(id => id !== '_mean' && S[id][1].n), tn = top ? S[top][1].n : 0;
  const lead = top ? `<p class="ok-line">Bisher am genauesten: <b>${esc(name(top))}</b>, im Schnitt ${f1(S[top], 1)} daneben (${tn} ${tn === 1 ? 'Tag' : 'Tage'}).${tn < 14 ? ' Noch wenig aussagekräftig, verlässlich nach etwa 2 bis 3 Wochen.' : ''}</p>` : '';
  box.innerHTML = (days ? lead + `<div class="scroll"><table class="verify-table"><thead><tr><th rowspan="2">#</th><th rowspan="2">Modell</th><th colspan="2" class="grp">Abweichung</th><th rowspan="2" class="num">Regen<br>richtig</th><th rowspan="2" class="num">Tage</th></tr><tr><th class="num">1 Tag<br>vorher</th><th class="num">3 Tage<br>vorher</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p class="ok-line">Sammle Daten seit ${dayShort(V.since)}: Die App merkt sich jeden Tag die Vorhersagen für die nächsten 3 Tage und vergleicht sie später mit den Messwerten.</p>`)
    + `<label class="toggle-line"><input type="checkbox" id="autoW" ${autoW && can ? 'checked' : ''} ${can ? '' : 'disabled'}> Bisher genauere Modelle im Mittelwert stärker gewichten${can ? '' : ' (ab 10 ausgewerteten Tagen)'}</label>`
    + `<p class="hint">Rückblick auf vergangene Tage: Abweichung = wie viel Grad die Vorhersage von Höchst- und Tiefstwert im Schnitt neben der Messung lag, wenn sie 1 oder 3 Tage vorher gerechnet wurde (kleiner ist besser). „Regen richtig“: wie oft das Modell am Vortag richtig lag, ob mindestens 1 mm fällt. Messwerte: nächstgelegene DWD-Station über Bright Sky${V.station ? ': ' + esc(V.station) : ''}. ${days} Tag${days === 1 ? '' : 'e'} ausgewertet.</p>`;
  $('autoW').onchange = e => { autoW = e.target.checked; store.set('wx.autoW', autoW); if(data) render(data); };
}

/* ----- 11. Orte im Vergleich ----- */
let cmpBusy = false;
async function loadCompare(force){
  const box = $('compareBody'); if(!box) return;
  const places = favs.map((f, i) => ({...f, i}));
  if(cur === -1 && gpsLoc) places.unshift({...gpsLoc, i: -1, name: gpsLoc.name || 'Aktueller Ort'});
  if(places.length < 2){ box.innerHTML = '<p class="hint">Lege über den Ort-Knopf mindestens einen weiteren Ort an, dann erscheint hier der Vergleich.</p>'; return; }
  const key = 'wx.cmp.' + places.map(p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2)).join(';');
  const c = store.get(key, null);
  if(c) renderCompare(places, c.r);
  if((!force && c && Date.now() - c.at < 3600e3) || cmpBusy) return;
  cmpBusy = true;
  try{
    let r = await fetchJSON('https://api.open-meteo.com/v1/forecast', {latitude: places.map(p => p.lat).join(','), longitude: places.map(p => p.lon).join(','),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max', timezone: 'auto', forecast_days: 3});
    if(!Array.isArray(r)) r = [r];
    r = r.map(x => x.daily);
    store.set(key, {at: Date.now(), r});
    renderCompare(places, r);
  }catch{ if(!c) box.innerHTML = '<p class="hint">Vergleich konnte nicht geladen werden.</p>'; }
  finally{ cmpBusy = false; }
}
function renderCompare(places, r){
  const D0 = r[0]?.time || [];
  const head = D0.map((dd, k) => `<th>${k === 0 ? 'Heute' : k === 1 ? 'Morgen' : WD[dateOf(dd).getDay()]}</th>`).join('');
  const rows = places.map((p, n) => {
    const d = r[n]; if(!d) return '';
    const cells = d.time.map((_, k) => `<td><span class="cmp-ic">${iconSVG(d.weather_code[k], true)}</span><b>${r0(d.temperature_2m_max[k])}°</b> <span class="mute">${r0(d.temperature_2m_min[k])}°</span><small>${d.precipitation_probability_max?.[k] != null ? d.precipitation_probability_max[k] + ' %' : ''}${(d.precipitation_sum[k] ?? 0) >= .1 ? ' · ' + fmt1(d.precipitation_sum[k]) + ' mm' : ''}</small></td>`).join('');
    const on = p.i === cur;
    return `<tr${on ? ' class="on"' : ''}><th><button class="link-btn" data-cmp="${p.i}">${esc(p.name)}</button></th>${cells}</tr>`;
  }).join('');
  $('compareBody').innerHTML = `<div class="scroll"><table class="cmp-table"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div><p class="hint">Ein Modellmix von Open-Meteo je Ort (nicht das Mehrmodell-Mittel der Hauptansicht). Tippe auf einen Ort, um zu ihm zu wechseln.</p>`;
}
$('compareBody').addEventListener('click', e => { const b = e.target.closest('[data-cmp]'); if(!b) return; const i = +b.dataset.cmp; if(i === -1){ cur = -1; store.set('wx.cur', -1); load(); } else selectLoc(i); if($('sheetDlg').open) $('sheetDlg').close(); window.scrollTo({top: 0, behavior: 'smooth'}); });

/* ----- 12. Teilen ----- */
function shareText(){
  if(!wxView) return null;
  const {d, i0, todayStr} = wxView, loc = curLoc(), now = hourStats(d, i0);
  const line = j => { const s = dayStats(d, j); const pr = useEns(d) ? d.ens.dprob[j] : (s.pN ? s.wetN / s.pN : null);
    return `${r0(s.min)}° bis ${r0(s.max)}°, ${cond(s.code).t}${pr != null ? `, Regen ${Math.round(pr * 100)} %` : ''}${s.p >= .1 ? ` (${fmt1(s.p)} mm)` : ''}`; };
  const j0 = d.days.indexOf(todayStr), out = [`Wetter ${loc.name}, ${new Date().toLocaleString('de-DE', {weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'})} Uhr`];
  out.push(`Jetzt ${r0(now.t)}°, ${cond(now.code).t}.`);
  const x = exOk(); if(x?.m15?.time) out.push(nowcastText(x).txt);
  if(j0 >= 0) out.push(`Heute: ${line(j0)}`);
  if(d.days[j0 + 1]) out.push(`Morgen: ${line(j0 + 1)}`);
  if(d.days[j0 + 2]) out.push(`${WD[dateOf(d.days[j0 + 2]).getDay()]}: ${line(j0 + 2)}`);
  const w = alerts?.list?.length ? alerts.list.map(a => a.headline_de || a.event_de || a.headline_en).filter(Boolean) : [];
  if(w.length) out.push('Warnung: ' + w.join('; '));
  return out.join('\n');
}
$('shareBtn').addEventListener('click', async () => {
  const text = shareText(); if(!text) return;
  const url = location.href.split('?')[0];
  try{
    if(navigator.share){ await navigator.share({title: 'Wetter', text, url}); return; }
    await navigator.clipboard.writeText(text + '\n' + url);
    const sb = $('shareBtn').querySelector('b'); sb.textContent = 'Kopiert ✓'; setTimeout(() => { sb.textContent = 'Teilen'; }, 2000);
  }catch{}
});

const tWhen = t => `${WD[dateOf(t).getDay()]} ${dayShort(t)} ${hh(t)}:00 Uhr`;
const histDayInfo = (d, nD) => ({t: `${WD[dateOf(d.t).getDay()]} ${dayShort(d.t)}${dateOf(d.t).getFullYear() !== new Date().getFullYear() ? dateOf(d.t).getFullYear() : ''}`, rows: [
  ['Höchstwert', d.tx != null ? fmt1(d.tx) + '°' : '–', '#e8463a'], ['Tiefstwert', d.tn != null ? fmt1(d.tn) + '°' : '–', '#3d7be0'],
  nD(d, 'tx') != null ? ['Klimamittel', `${r0(nD(d, 'tn'))}° / ${r0(nD(d, 'tx'))}°`] : null,
  ['Regen', (d.p ?? 0) >= .05 ? fmt1(d.p) + ' mm' : 'trocken', 'var(--rain)'], (d.sn ?? 0) > 0 ? ['Schnee', fmt1(d.sn) + ' cm', 'var(--snow)'] : null,
  d.s != null ? ['Sonne', fmt1(d.s / 3600) + ' Std.', '#ffc22e'] : null, d.g != null ? ['Böen bis', r0(d.g) + ' km/h'] : null]});
const histMonthInfo = m => ({t: `${m.lbl} ${m.y}${m.full ? '' : ' (bisher)'}`, rows: [
  ['Ø Höchstwert', fmt1(m.txm) + '°', '#e8463a'], ['Ø Tiefstwert', fmt1(m.tnm) + '°', '#3d7be0'], ['Extreme', `${r0(m.tnAbs)}° / ${r0(m.txAbs)}°`],
  m.ntx != null ? ['Klimamittel', `${r0(m.ntn)}° / ${r0(m.ntx)}°`] : null, m.tn != null ? ['Abweichung', signed(m.t - m.tn)] : null,
  ['Regen', `${r0(m.p)} mm${m.pn ? ` (${Math.round(m.p / m.pn * 100)} %)` : ''}`, 'var(--rain)']]});

/* ================= Antippen: senkrechte Linie mit den Werten dieses Zeitpunkts ================= */
function setProbe(svg, xs, info){ if(!svg) return; hideProbe(svg); svg._probe = {xs, info, base: svg._pbase}; svg.classList.add('probe-able'); }
// Grafiken im selben Bereich mit gemeinsamer Zeitachse (base = Stundenindex von k = 0)
const probeMates = svg => { const sec = svg.closest('[data-sec]'); if(!sec || svg._probe?.base == null) return [];
  return [...sec.querySelectorAll('svg.probe-able')].filter(s => s !== svg && s._probe?.base != null && s.getClientRects().length); };
function probeLine(svg, k){
  svg.querySelector('.probe-g')?.remove();
  const vb = svg.viewBox.baseVal, x = svg._probe.xs[k];
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'probe-g');
  g.innerHTML = `<line x1="${x}" y1="${vb.y}" x2="${x}" y2="${vb.y + vb.height}" stroke="currentColor" stroke-width="1.6" opacity=".6"/>`;
  svg.append(g); svg._probeK = k; svg._lineOnly = true;
  const box = probeHost(svg)?.querySelector(':scope > .probe-box'); if(box && box._svg === svg) box.remove();
}
// Zeile der Übersicht, die eine ausführlichere Grafik ersetzt (z. B. „Regen“ der Temperatur, wenn Niederschlag zugeschaltet ist)
const PROBE_COVERS = {rainChart: ['Regen'], windChart: ['Wind / Böen'], rsRain: ['Regen']};
function showProbeAll(svg, k){
  const mates = probeMates(svg); if(!mates.length) return showProbe(svg, k);
  const abs = svg._probe.base + k, all = [];
  [...svg.closest('[data-sec]').querySelectorAll('svg.probe-able')].filter(s => s === svg || mates.includes(s)).forEach(s => {
    const kk = s === svg ? k : abs - s._probe.base;
    if(kk < 0 || kk >= s._probe.xs.length){ hideProbe(s); return; }
    if(s !== svg) probeLine(s, kk);
    all.push({id: s.id, rows: s._probe.info(kk).rows || []});
  });
  showProbe(svg, k, all);
}
const probeHost = svg => svg.closest('.pin-host') || svg.closest('#daysStrip') || svg.parentElement;
function hideProbe(svg){
  svg.querySelector('.probe-g')?.remove(); svg._probeK = null; svg._lineOnly = false;
  const box = probeHost(svg)?.querySelector(':scope > .probe-box'); if(box && box._svg === svg) box.remove();
}
function showProbe(svg, k, extra = []){
  const P = svg._probe; if(!P) return;
  svg.querySelector('.probe-g')?.remove();
  const vb = svg.viewBox.baseVal, x = P.xs[k];
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'probe-g');
  g.innerHTML = `<line x1="${x}" y1="${vb.y}" x2="${x}" y2="${vb.y + vb.height}" stroke="currentColor" stroke-width="1.6" opacity=".6"/>`;
  svg.append(g); svg._probeK = k; svg._lineOnly = false;
  const host = probeHost(svg); if(getComputedStyle(host).position === 'static') host.style.position = 'relative';
  let box = host.querySelector(':scope > .probe-box');
  if(!box){ box = document.createElement('div'); box.className = 'probe-box'; host.append(box); }
  const inf = P.info(k);
  if(extra.length){   // Werte aller Grafiken in ihrer Reihenfolge; gleiche Bezeichnung nur einmal
    const covered = new Set(extra.flatMap(e => PROBE_COVERS[e.id] || [])), have = new Set();
    inf.rows = [];
    extra.forEach(e => e.rows.forEach(r => { if(r && !covered.has(r[0]) && !have.has(r[0])){ have.add(r[0]); inf.rows.push(r); } }));
  }
  box.innerHTML = `<b>${esc(inf.t)}</b>` + inf.rows.filter(r => r && r[1] != null && r[1] !== '').map(r => `<span>${r[2] ? `<i style="background:${r[2]}"></i>` : ''}${esc(r[0])}<em>${esc(String(r[1]))}</em></span>`).join('');
  box._svg = svg;
  placeProbe(svg);
}
function placeProbe(svg){
  const host = probeHost(svg), box = host.querySelector(':scope > .probe-box');
  if(!box || box._svg !== svg || svg._probeK == null) return;
  const vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect(), hr = host.getBoundingClientRect();
  const sx = r.left + (svg._probe.xs[svg._probeK] - vb.x) * r.width / vb.width - hr.left;
  // Seite mit genug Platz wählen; reicht keine, die größere nehmen und das Kästchen schmaler machen
  const M = 10, gap = 10, roomR = hr.width - sx - gap - M, roomL = sx - gap - M;
  box.style.maxWidth = '';
  let bw = box.offsetWidth, right = bw <= roomR || (bw > roomL && roomR >= roomL);
  if(bw > (right ? roomR : roomL)){ box.style.maxWidth = Math.max(120, right ? roomR : roomL) + 'px'; bw = box.offsetWidth; }
  let left = right ? sx + gap : sx - gap - bw;
  left = Math.max(M, Math.min(left, hr.width - M - bw));
  box.style.left = left + 'px'; box.style.top = (r.top - hr.top + 6) + 'px';
  // lange Kästchen (alle Werte) nicht unter die Bedienleiste rutschen lassen
  const lim = innerHeight - (document.documentElement.classList.contains('app-mode') ? 104 : 12), bb = box.getBoundingClientRect();
  if(bb.bottom > lim) box.style.top = (r.top - hr.top + 6 - Math.min(bb.bottom - lim, Math.max(0, bb.top - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stick-top2')) || 0) - 62))) + 'px';
  box.style.visibility = sx < 0 || sx > hr.width ? 'hidden' : 'visible';
}
const svgX = (svg, cx) => { const vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect(); return vb.x + (cx - r.left) * vb.width / r.width; };
const nearestK = (xs, v) => { let b = 0; xs.forEach((x, k) => { if(Math.abs(x - v) < Math.abs(xs[b] - v)) b = k; }); return b; };
let probePT = 'touch';
document.addEventListener('pointerdown', e => { probePT = e.pointerType; }, true);
document.addEventListener('click', e => {
  const svg = e.target.closest?.('svg.probe-able');
  const mates = svg ? probeMates(svg) : [];
  document.querySelectorAll('svg.probe-able').forEach(s => { if(s !== svg && !mates.includes(s) && s._probeK != null) hideProbe(s); });
  if(!svg) return;
  const k = nearestK(svg._probe.xs, svgX(svg, e.clientX));
  // Finger: nochmal auf dieselbe Stelle tippen blendet aus (in allen Grafiken); Maus: Linie folgt ohnehin dem Zeiger
  if(svg._probeK === k && !svg._lineOnly && probePT !== 'mouse'){ hideProbe(svg); mates.forEach(hideProbe); } else showProbeAll(svg, k);
});
document.addEventListener('pointerout', e => {
  if(e.pointerType !== 'mouse') return;
  const svg = e.target.closest?.('svg.probe-able');
  if(svg && !svg.contains(e.relatedTarget)){ hideProbe(svg); probeMates(svg).forEach(hideProbe); }
});
// mit der Maus: Linie folgt dem Zeiger
document.addEventListener('pointermove', e => {
  if(e.pointerType !== 'mouse') return;
  const svg = e.target.closest?.('svg.probe-able'); if(!svg) return;
  const k = nearestK(svg._probe.xs, svgX(svg, e.clientX));
  if(svg._probeK !== k || svg._lineOnly) showProbeAll(svg, k);
});
document.addEventListener('scroll', e => { e.target.querySelectorAll?.('svg.probe-able').forEach(s => { if(s._probeK != null) placeProbe(s); }); }, true);

/* ================= Startseite: Kacheln, Blätter von unten, Mehr-Menü =================
   Die Startseite zeigt nur Warnung, 48 Stunden, 14 Tage und Kacheln. Alles andere öffnet sich als Blatt:
   Die vorhandenen Bereiche werden dafür samt Inhalt ins Blatt verschoben und beim Schließen zurückgelegt. */
const sheetHome = new Map();
function sheetBack(){ sheetHome.forEach((ph, el) => ph.replaceWith(el)); sheetHome.clear(); }
function openSheet(title, secs = [], html = ''){
  sheetBack();
  const body = $('sheetBody');
  $('sheetTitle').textContent = title;
  body.innerHTML = html;
  body.classList.toggle('single', secs.length === 1);
  secs.forEach(id => {
    const el = document.querySelector(`[data-sec="${id}"]`); if(!el) return;
    const ph = document.createComment(id); el.before(ph); sheetHome.set(el, ph); body.append(el);
  });
  if(!$('sheetDlg').open) $('sheetDlg').showModal();
  body.scrollTop = 0;
  requestAnimationFrame(() => dispatchEvent(new Event('resize')));
}
$('sheetDlg').addEventListener('close', () => { sheetBack(); requestAnimationFrame(() => dispatchEvent(new Event('resize'))); });
// Antippen außerhalb schließt das Blatt
['sheetDlg', 'moreDlg'].forEach(id => $(id).addEventListener('click', e => { if(e.target === e.currentTarget) e.currentTarget.close(); }));

function openHours(t = 'rain'){ if(ADDONS.includes(t)) setAddon(t, true); (ADDONS.includes(t) ? $('pane-' + t) : document.querySelector('[data-sec="hours"]')).scrollIntoView({behavior: 'smooth', block: 'start'}); }

const TILE_ORDER = ['winter', 'wind', 'pollen', 'uv', 'wear', 'act', 'detail'];
const TILE_OPEN = {winter: ['Winter & Glätte', 'winter'], act: ['Aktivitäten', 'act'], detail: ['Wetter-Details', 'detail'], pollen: ['Pollenflug', 'pollen']};
function renderTiles(){
  const box = document.getElementById('tiles'); if(!box) return;
  // UV und Pollen kommen direkt aus den geladenen Daten
  TILES.uv = null; TILES.pollen = null;
  if(wxView?.d?.uv){
    const {d, todayStr} = wxView, j = d.days.indexOf(todayStr), v = d.uv.dmax?.[j];
    if(v != null && v >= 2.5){ const c = uvCat(v); TILES.uv = {label: 'UV-Index', value: `${c.n} · ${c.t}`, sub: v >= 5.5 ? 'heute mittags Sonnenschutz' : 'heute Höchstwert', col: v >= 7.5 ? '#e5342b' : v >= 5.5 ? '#f28a1f' : '#f2c218', tab: 'uv'}; }
  }
  try{ const pt = pollenToday(); if(pt) TILES.pollen = {label: 'Pollen', value: `${pt.name} ${PLEVEL[pt.lvl][1]}`, sub: 'heute, stärkste Belastung', col: '#3fae49'}; }catch{}
  const keys = TILE_ORDER.filter(k => TILES[k]);
  box.innerHTML = keys.map(k => { const t = TILES[k];
    return `<button class="tile" data-tile="${k}" type="button"><span class="tile-l"><i style="background:${t.col}"></i>${esc(t.label)}</span><b>${esc(t.value)}</b>${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</button>`; }).join('');
  box.classList.toggle('odd', keys.length % 2 === 1);
}
$('tiles').addEventListener('click', e => {
  const b = e.target.closest('[data-tile]'); if(!b) return;
  const k = b.dataset.tile, t = TILES[k]; if(!t) return;
  if(t.tab) return openHours(t.tab);
  if(t.html) return openSheet(t.label, [], t.html);
  const [title, sec] = TILE_OPEN[k]; openSheet(title, [sec]);
});

/* ----- Schmale Leiste oben, sobald der Kopf weggescrollt ist ----- */
{
  const bar = document.createElement('div'); bar.id = 'miniBar'; bar.className = 'mini-bar';
  bar.innerHTML = '<button type="button" aria-label="Nach oben"><span class="mb-ic"></span><b class="mb-t"></b><span class="mb-c"></span><span class="mb-l"></span></button>';
  document.body.append(bar);
  const sync = () => {
    bar.className = 'mini-bar ' + [...$('hero').classList].filter(c => c.startsWith('sky-')).join(' ') + (bar.classList.contains('show') ? ' show' : '');
    bar.querySelector('.mb-ic').innerHTML = $('nowIcon').innerHTML;
    bar.querySelector('.mb-t').textContent = $('nowTemp').textContent;
    bar.querySelector('.mb-c').textContent = $('nowCond').textContent;
    bar.querySelector('.mb-l').textContent = $('locName').textContent;
  };
  const mo = new MutationObserver(sync);
  ['nowIcon', 'nowTemp', 'nowCond', 'locName'].forEach(id => mo.observe($(id), {childList: true, characterData: true, subtree: true}));
  mo.observe($('hero'), {attributes: true, attributeFilter: ['class']});
  sync();
  new IntersectionObserver(([e]) => bar.classList.toggle('show', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(document.querySelector('.hero .top'));
  bar.addEventListener('click', () => window.scrollTo({top: 0, behavior: 'smooth'}));
}

/* ----- Modellauswahl und Uhrzeitleiste haften beim Scrollen unter der schmalen Kopfleiste ----- */
{
  const chips = document.querySelector('[data-sec="chips"]'), root = document.documentElement.style;
  const setTop = () => {
    const mh = $('miniBar')?.offsetHeight || 0;
    const ch = chips && chips.offsetParent && !chips.closest('#sheetBody') ? chips.offsetHeight : 0;
    root.setProperty('--stick-top', mh + 'px'); root.setProperty('--stick-top2', (mh + ch) + 'px');
  };
  addEventListener('resize', setTop);
  if(window.ResizeObserver){ const ro = new ResizeObserver(setTop); ro.observe($('miniBar')); if(chips) ro.observe(chips); }
  new MutationObserver(setTop).observe(document.querySelector('main'), {attributes: true, subtree: true, attributeFilter: ['class', 'hidden']});
  setTop();
}

/* ----- Ein Tag im Detail ----- */
function openDaySheet(date){
  const d = wxView?.d; if(!d) return;
  const j = d.days.indexOf(date); if(j < 0) return;
  const today = wxView.todayStr, s = dayStats(d, j);
  const rows = [];
  d.times.forEach((t, i) => {
    if(!t.startsWith(date) || i < wxView.i0) return;
    const hr = +t.slice(11, 13);
    if(date !== today && hr % 2) return;            // spätere Tage: alle 2 Stunden
    const h = hourStats(d, i); if(h.t == null) return;
    const pr = rainP(d, i, h), wet = (h.p ?? 0) >= 0.1;
    rows.push(`<tr><td>${String(hr).padStart(2, '0')}</td><td class="ds-ic">${iconSVG(h.code, h.day)}</td><td class="ds-t">${r0(h.t)}°</td>
      <td class="ds-p${wet ? ' wet' : ''}">${wet ? fmt1(h.p) + ' mm' : ''}${pr >= .1 ? `<small>${Math.round(pr * 100)} %</small>` : ''}</td><td class="ds-w">${h.wind != null ? r0(h.wind) : '–'}${h.gust ? `<small>Böen ${r0(h.gust)}</small>` : ''}</td></tr>`);
  });
  const hours = rows.length ? `<div class="scroll"><table class="ds-table"><thead><tr><th>Uhr</th><th></th><th>Temp.</th><th>Regen</th><th>Wind km/h</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : '<p class="hint">Für diesen Tag gibt es keine Stundenwerte mehr, nur Tageswerte.</p>';
  const head = `<div class="ds-head">${iconSVG(s.code, true)}<div><b>${r0(s.min)}° / ${r0(s.max)}°</b><span>${esc(cond(s.code).t)}${s.p != null && s.p >= .1 ? ` · ${fmt1(s.p)} mm` : ''}</span></div></div>`;
  openSheet(`${date === today ? 'Heute' : dayName(date, today)}, ${dayShort(date)}`, [], head + hours + '<h3 class="hist-h">Was die Modelle sagen</h3>' + dayDetail(d, j, s));
}

/* ----- Mehr ----- */
$('moreBtn').addEventListener('click', () => $('moreDlg').showModal());
$('refreshMore').addEventListener('click', () => { $('moreDlg').close(); $('refreshBtn').click(); });
$('moreDlg').addEventListener('click', e => {
  const b = e.target.closest('[data-more]'); if(!b) return;
  $('moreDlg').close();
  if(b.dataset.more === 'pro') openSheet('Modelle & Qualität', ['chips', 'agree', 'verify', 'compare']);
  else if(b.dataset.more === 'set') $('setBtn').click();
  else if(b.dataset.more === 'info') $('infoBtn').click();
  else if(b.dataset.more === 'widget') openWidgetSheet();
});

/* ----- Widget für den Startbildschirm (Scriptable) ----- */
const WIDGET_URL = 'widget/wetter-widget.js';
let widgetCode = null;
function openWidgetSheet(){
  // Code schon beim Öffnen holen: iOS erlaubt das Kopieren nur direkt beim Tippen, nicht nach einem Netzabruf
  if(!widgetCode) fetch(WIDGET_URL, {cache: 'no-cache'}).then(r => r.ok ? r.text() : Promise.reject()).then(t => { widgetCode = t; }).catch(() => {});
  openSheet('Widget fürs iPhone', [], `
    <div class="widget-help">
      <p>Das Widget zeigt Temperatur, Wetter, Höchst- und Tiefstwert, die Regen-Ansage und eine 12-Stunden-Grafik – als gewichtetes Mittel derselben Modelle wie die App (ohne MOSMIX). Es läuft in <b>Scriptable</b>, einer kostenlosen App, die kleine JavaScript-Programme als Widget anzeigt.</p>
      <ol>
        <li><b>Scriptable</b> aus dem App Store laden.</li>
        <li>Hier auf <b>Code kopieren</b> tippen.</li>
        <li>In Scriptable oben rechts <b>+</b> tippen, den Code einfügen, oben auf den Namen tippen und <b>Wetter</b> nennen. Mit ▶︎ testen: Standortzugriff erlauben.</li>
        <li>Auf dem Startbildschirm lange drücken → <b>Bearbeiten</b> → <b>Widget hinzufügen</b> → <b>Scriptable</b> → Größe wählen.</li>
        <li>Das neue Widget lange drücken → <b>Widget bearbeiten</b> → bei <i>Script</i> „Wetter“ wählen, bei <i>When Interacting</i> „Open URL“.</li>
      </ol>
      <p><button type="button" class="btn-primary" id="widgetCopy">Code kopieren</button> <span id="widgetCopyMsg" class="hint" role="status"></span></p>
      <p class="hint"><b>Ort festlegen</b> (Feld <i>Parameter</i> beim Bearbeiten): leer = aktueller Standort, <code>Egmating</code>, <code>Taufkirchen</code> oder <code>48.06,11.62,Name</code>. Für den Sperrbildschirm gibt es eine runde, eine rechteckige und eine Text-Variante.</p>
      <p class="hint"><b>Ausblick</b> (mittleres Widget): Parameter <code>Ausblick</code> zeigt links die nächsten Stunden, rechts die nächsten 4 Tage. Mit festem Ort: <code>Egmating; Ausblick</code>. Tipp: zwei mittlere Widgets übereinander in einem Stapel – zum Durchwischen.</p>
      <p class="hint">iOS aktualisiert Widgets selbst, meist alle 15–30 Minuten. Ein ⚠︎ vor der Uhrzeit heißt: kein Netz, es wird der letzte Stand gezeigt. Ein Tipp auf das Widget öffnet die Wetter-App in Safari. <a href="${WIDGET_URL}" target="_blank" rel="noopener">Code ansehen</a></p>
    </div>`);
}
document.addEventListener('click', async e => {
  if(e.target.id !== 'widgetCopy') return;
  const msg = $('widgetCopyMsg');
  try{
    if(widgetCode) await navigator.clipboard.writeText(widgetCode);
    else await navigator.clipboard.write([new ClipboardItem({'text/plain': fetch(WIDGET_URL, {cache: 'no-cache'}).then(r => r.blob())})]);
    msg.textContent = 'Kopiert ✓ – jetzt in Scriptable einfügen';
  }catch{
    msg.innerHTML = 'Kopieren ging nicht. Bitte <a href="' + WIDGET_URL + '" target="_blank" rel="noopener">Code öffnen</a>, alles markieren und kopieren.';
  }
});

const APP_VER = 53;   // bei jedem Update zusammen mit dem Cache in sw.js hochzählen
const showVer = () => {
  const t = x => new Date(x).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  const pv = document.querySelector('meta[name="app-ver"]')?.content || '?';
  $('appVer').textContent = `Version ${APP_VER} (Seite ${pv}) · ${document.documentElement.classList.contains('ios-app') ? 'iPhone-App' : document.documentElement.classList.contains('app-mode') ? 'App' : 'Browser'}`
    + (loadInfo ? ` · letzter Abruf ${t(loadInfo.at)}: ${loadInfo.ok === true ? 'ok' : loadInfo.ok === false ? 'Fehler' : ''} ${loadInfo.msg}` : ' · noch kein Abruf');
};
$('moreBtn').addEventListener('click', showVer); showVer();

/* ================= Start ================= */
$('showModels').checked = store.get('wx.showModels', false);
load();
if('serviceWorker' in navigator && location.protocol === 'https:'){
  const hadSW = !!navigator.serviceWorker.controller; let reloaded = false;
  // neue Version übernommen → einmal neu laden, damit die neuen Dateien sofort gelten
  navigator.serviceWorker.addEventListener('controllerchange', () => { if(hadSW && !reloaded){ reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => r.update()).catch(() => {});
}
}

/* ---------- Feste Achsen: Skalenbeschriftung bleibt beim seitlichen Wischen stehen ---------- */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  // Phase 1: nur lesen (Maße), Phase 2: nur schreiben – sonst rechnet der Browser bei jeder Grafik das Layout neu
  const measure = svg => {
    const vb = svg.viewBox.baseVal, W = vb?.width, H = vb?.height, Y = vb?.y || 0;
    const labels = [...svg.querySelectorAll('text.yax')];
    if(!W || !H || !labels.length) return {svg, skip: true};
    const sw = svg.getBoundingClientRect().width;
    if(sw <= 0) return {svg, skip: true};
    const wrap = svg.parentElement;
    return {svg, W, H, Y, s: sw / W, pad: parseFloat(getComputedStyle(wrap).paddingLeft) || 0,
      bg: getComputedStyle(wrap.closest('.card') || document.body).backgroundColor || 'transparent',
      labels: labels.map(t => ({t, b: t.getBBox()}))};
  };
  const apply = m => {
    const {svg} = m, wrap = svg.parentElement;
    let host = wrap.parentElement;
    if(!host.classList.contains('pin-host')){ host = document.createElement('div'); host.className = 'pin-host'; wrap.before(host); host.append(wrap); }
    host.querySelectorAll('.axis-pin').forEach(e => e.remove());
    if(m.skip) return host;
    const {W, H, Y, s, pad, bg} = m;
    const groups = {l: [], r: []};
    m.labels.forEach(L => groups[L.b.x + L.b.width / 2 < W / 2 ? 'l' : 'r'].push(L));
    const make = (side, list) => {
      if(!list.length) return;
      const x0 = Math.min(...list.map(L => L.b.x)) - 4, x1 = Math.max(...list.map(L => L.b.x + L.b.width)) + 4;
      const o = document.createElementNS(NS, 'svg');
      o.setAttribute('class', `axis-pin axis-${side}`);
      o.setAttribute('aria-hidden', 'true');
      const ux = side === 'l' ? -pad / s : x0, uw = side === 'l' ? x1 + pad / s : W - x0 + pad / s;
      o.setAttribute('viewBox', `${ux} ${Y} ${uw} ${H}`);
      o.setAttribute('width', uw * s); o.setAttribute('height', H * s);
      const fade = 10 / s, gid = `pf${side}${Math.random().toString(36).slice(2, 7)}`;
      const gx = side === 'l' ? `x1="0" x2="1"` : `x1="1" x2="0"`;
      o.innerHTML = `<defs><linearGradient id="${gid}" ${gx}><stop offset="0" stop-color="${bg}"/><stop offset="${Math.max(0, 1 - fade / uw)}" stop-color="${bg}" stop-opacity=".92"/><stop offset="1" stop-color="${bg}" stop-opacity="0"/></linearGradient></defs>`
        + `<rect x="${ux}" y="${Math.max(Y, 0)}" width="${uw}" height="${H + Math.min(Y, 0)}" fill="url(#${gid})"/>` + list.map(L => L.t.outerHTML).join('');
      host.append(o);
    };
    make('l', groups.l); make('r', groups.r);
    return host;
  };
  const readSc = host => { const wrap = host?.querySelector('.chart-wrap'); return wrap ? {host, max: wrap.scrollWidth - wrap.clientWidth, sl: wrap.scrollLeft} : null; };
  const writeSc = r => { if(!r) return;
    const l = r.host.querySelector('.axis-l'), rr = r.host.querySelector('.axis-r');
    if(l) l.style.visibility = r.max > 1 && r.sl > 2 ? 'visible' : 'hidden';
    if(rr) rr.style.visibility = r.max > 1 && r.sl < r.max - 2 ? 'visible' : 'hidden'; };
  const update = host => writeSc(readSc(host));
  const queue = new Set(); let raf = 0;
  const later = svg => { queue.add(svg); if(!raf) raf = requestAnimationFrame(() => {
    raf = 0; const ms = [...queue].map(measure); queue.clear();
    const hosts = ms.map(apply); hosts.map(readSc).forEach(writeSc);
  }); };
  document.querySelectorAll('.chart-wrap > svg').forEach(svg => {
    new MutationObserver(() => later(svg)).observe(svg, {childList: true});
    svg.parentElement.addEventListener('scroll', () => update(svg.parentElement.parentElement), {passive: true});
    if(window.ResizeObserver) new ResizeObserver(() => later(svg)).observe(svg.parentElement);
    later(svg);
  });
})();

/* ================= Erklärtexte einklappen, Temperatur im kleinen Kopf ================= */
(() => {
  let pend = false;
  const run = () => {
    pend = false;
    const hs = [...document.querySelectorAll('main .card .hint')];
    hs.forEach(h => { if(!h.classList.contains('clamp') && h.textContent.length > 120) h.classList.add('clamp'); });
    const res = hs.filter(h => h.classList.contains('clamp') && !h.classList.contains('open') && h.offsetParent).map(h => [h, h.scrollHeight > h.clientHeight + 2]);
    res.forEach(([h, more]) => { if(h.classList.contains('more') !== more) h.classList.toggle('more', more); });
  };
  const sched = () => { if(!pend){ pend = true; requestAnimationFrame(run); } };
  window.clampHints = sched;
  new MutationObserver(sched).observe(document.querySelector('main'), {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden']});
  addEventListener('resize', sched);
  document.querySelector('main').addEventListener('click', e => {
    const h = e.target.closest('.hint.clamp'); if(!h || e.target.closest('a,button,input,select,label')) return;
    if(h.classList.contains('open') || h.classList.contains('more')) h.classList.toggle('open');
  });
  sched();
  const top = document.querySelector('.hero .top'), nt = document.getElementById('nowTemp');
  const cp = () => { top.dataset.now = nt.textContent.trim() === '–°' ? '' : nt.textContent.trim(); };
  new MutationObserver(cp).observe(nt, {childList: true, characterData: true, subtree: true}); cp();
})();
