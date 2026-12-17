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
const HOURLY = 'temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,is_day';
const DAILY  = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,sunrise,sunset,sunshine_duration';
const DEFAULT_LOC = {name:'Egmating', sub:'Oberbayern', lat:48.0036, lon:11.7969};
const STALE_MIN = 20;
const GPS_MIN = 10;   // Standort höchstens alle 10 Minuten neu bestimmen
const ENS_MODELS = ['dwd_icon_seamless_eps', 'ecmwf_ifs025_ensemble'];
const RAIN_MM = 0.1;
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
let modelOn = {...Object.fromEntries(MODELS.map(m => [m.id, m.on])), ...store.get('wx.models', {})};
let weighted = store.get('wx.weighted', true);
let data = null;
let dayView = store.get('wx.dayView', 'list');   // 'list' oder 'strip'
let alerts = null;   // {key, at, list, loc, error}

const $ = id => document.getElementById(id);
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
    models: id, timezone: 'auto', forecast_days: 10, wind_speed_unit: 'kmh'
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
    precipitation_probability: f(w => w.precipitation_probability)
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
  u.search = new URLSearchParams({latitude: loc.lat, longitude: loc.lon, hourly: 'precipitation', models: id, timezone: 'auto', forecast_days: 10});
  const r = await fetch(u);
  if(!r.ok) throw new Error(id + ': HTTP ' + r.status);
  return r.json();
}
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
  if(key === `${curLoc().lat.toFixed(2)},${curLoc().lon.toFixed(2)}`){ renderWarn(); if(data) render(data); }
}
function renderWarn(){
  const el = $('warn');
  const link = '<a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html" target="_blank" rel="noopener">beim DWD</a>';
  if(!alerts){ el.innerHTML = ''; return; }
  if(alerts.error){ el.innerHTML = `<p class="warn-none">Warnungen gerade nicht abrufbar. Aktuelle Warnungen ${link}.</p>`; return; }
  if(!alerts.loc && !alerts.list.length){ el.innerHTML = `<p class="warn-none">Amtliche DWD-Warnungen gibt es nur für Orte in Deutschland.</p>`; return; }
  const place = alerts.loc?.name_short || alerts.loc?.name || curLoc().name;
  if(!alerts.list.length){ el.innerHTML = `<p class="warn-none"><span class="dot" style="background:#2eaf6a"></span>Keine amtlichen Warnungen für ${esc(place)}. Quelle: Deutscher Wetterdienst.</p>`; return; }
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

async function load(force = false){
  if(cur === -1 && (force || !gpsLoc || Date.now() - (gpsLoc.at || 0) > GPS_MIN * 60e3)){
    try{ await locate(); }
    catch{
      if(!gpsLoc){ cur = 0; store.set('wx.cur', 0); $('stamp').textContent = 'Standort nicht freigegeben, zeige ' + favs[0].name; }
    }
  }
  const loc = curLoc();
  $('locName').textContent = loc.name;
  $('locGps').toggleAttribute('hidden', cur !== -1);
  if(!alerts || alerts.key !== `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`){ alerts = null; renderWarn(); }
  loadAlerts(loc, force);
  const key = `wx.cache.${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}`;
  const cached = store.get(key, null);
  const models = activeModels();
  const sig = models.map(m => m.id).join(',');
  if(cached && cached.sig === sig){
    render(cached);
    if(!force && Date.now() - cached.at < STALE_MIN * 60e3) return;
  }
  $('refreshBtn').classList.add('spin');
  try{
    const ensP = Promise.allSettled(ENS_MODELS.map(id => fetchEns(loc, id)));
    const res = await Promise.allSettled(models.map(m => m.src === 'mosmix' ? fetchMosmix(loc) : fetchModel(loc, m.id)));
    const ok = [];
    res.forEach((r, i) => { if(r.status === 'fulfilled' && (r.value?.hourly?.time || r.value?.weather)) ok.push({m: models[i], d: r.value}); });
    if(!ok.some(o => o.d.hourly?.time)) throw new Error('Keine Daten');
    const merged = merge(ok);
    merged.at = Date.now();
    merged.sig = sig;
    merged.failed = res.map((r, i) => r.status === 'rejected' ? models[i].name : null).filter(Boolean);
    const ens = (await ensP).filter(r => r.status === 'fulfilled').map(r => r.value);
    merged.ens = ensProb(ens, merged.times, merged.days);
    pruneCache();
    store.set(key, merged);
    render(merged);
  }catch(e){
    if(!cached) showError('Vorhersage konnte nicht geladen werden. Bitte Internetverbindung prüfen.');
    else $('stamp').textContent = stampText(cached) + ' · offline, zeige letzten Stand';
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
  const ids = sel ? d.models.filter(id => sel.includes(id)) : d.models;
  if(!ids.length || ids.length === d.models.length) return {...d, filtered: false};
  const ix = ids.map(id => d.models.indexOf(id));
  const sub = B => Object.fromEntries(Object.entries(B).map(([k, arr]) => [k, ix.map(i => arr[i])]));
  return {...d, models: ids, H: sub(d.H), D: sub(d.D), filtered: true};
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
  const col = v => d.H[v].map(a => a[i]);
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
    day: isDay.length ? mean(isDay) >= .5 : true
  };
}
function dayStats(d, j){
  const lead = (j - (d._t0 ?? 0)) * 24 + 12;
  const W = d.models.map(id => weight(id, lead));
  const col = v => d.D[v].map(a => a[j]);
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

function stampText(d){
  const t = new Date(d.at);
  return `Stand ${t.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'})} · ${d.models.length} Modelle`;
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
  $('nowMeta').textContent = `Gefühlt ${r0(nowS.feel)}° · Heute ${r0(today.min)}° bis ${r0(today.max)}° · Wind ${r0(nowS.wind)} km/h ${compass(nowS.dir)}`;
  $('hero').className = 'hero ' + skyClass(c.k, nowS.day);
  document.querySelector('meta[name=theme-color]').content = nowS.day ? '#2a6fb8' : '#0b1430';
  $('summary').textContent = summary(d, i0);
  $('meanLabel').textContent = weighted ? 'gewichtetes Mittel der Modelle (Regionalmodelle zählen in den ersten 48 Stunden doppelt, danach ECMWF)' : 'Mittel aller Modelle';
  let st = stampText(raw);
  if(d.filtered) st += ` · Ansicht: ${d.models.map(id => MODELS.find(m => m.id === id).name).join(', ')}`;
  if(d.failed?.length) st += ` · nicht erreichbar: ${d.failed.join(', ')}`;
  $('stamp').textContent = st;

  renderLegend(d);
  drawHours(d, i0);
  drawRain(d, i0);
  drawWind(d, i0);
  if(dayView === 'strip') renderStrip(d, todayStr); else renderDays(d, todayStr, nowS.t);
  renderAgree(d, todayStr);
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
  const spread = Math.max(...hs.map(h => (h.s.tmax ?? 0) - (h.s.tmin ?? 0)));
  if(spread >= 5) parts.push(`Die Modelle liegen bei der Temperatur bis zu ${Math.round(spread)} Grad auseinander, die Vorhersage ist unsicher.`);
  return parts.join(' ');
}

function renderLegend(d){
  const on = $('showModels').checked;
  const el = $('legend');
  el.hidden = !on;
  el.innerHTML = d.models.map(id => { const m = MODELS.find(x => x.id === id); return `<span><i style="background:${m.c}"></i>${esc(m.name)}</span>`; }).join('');
}

/* ----- 48-Stunden-Diagramm ----- */
function drawHours(d, i0){
  const svg = $('hourChart');
  const N = Math.min(48, d.times.length - i0);
  const S = [];
  for(let k = 0; k < N; k++) S.push(hourStats(d, i0 + k));
  const step = 46, padL = 26, padR = 26, H = 282;
  const W = padL + padR + step * (N - 1);
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yLbl = 18, yTop = 96, yBot = 212, ySun = 246;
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
  S.forEach((s, k) => {
    const t = d.times[i0 + k], mid = hh(t) === '00';
    if(mid) o += `<line x1="${x(k) - step/2}" y1="${yLbl + 8}" x2="${x(k) - step/2}" y2="${H}" stroke="${line}" stroke-width="1.5"/>`;
    o += `<text x="${x(k)}" y="${yLbl}" text-anchor="middle" font-size="13" font-weight="${k === 0 || mid ? 800 : 600}" fill="${k === 0 || mid ? 'currentColor' : mute}">${k === 0 ? 'Jetzt' : mid ? WD[dateOf(t).getDay()] : hh(t)}</text>`;
  });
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
  svg.innerHTML = o;
}

/* ----- Niederschlags-Diagramm ----- */
function drawRain(d, i0){
  const svg = $('rainChart');
  const N = Math.min(48, d.times.length - i0);
  const S = [];
  for(let k = 0; k < N; k++){ const s = hourStats(d, i0 + k); S.push({...s, pr: rainP(d, i0 + k, s)}); }
  const step = 30, padL = 22, padR = 30;
  const W = padL + padR + step * (N - 1), H = 270;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yPrTop = 26, yPrBot = 110, yMmTop = 150, yMmBot = 232, yTime = 258;
  const yPr = v => yPrBot - v * (yPrBot - yPrTop);
  const pMax = Math.max(1, ...S.map(s => s.pmax ?? 0));
  const yMm = v => yMmBot - Math.min(v, pMax) / pMax * (yMmBot - yMmTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00'){
    o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
    o += `<text x="${x(k) - step/2 + 5}" y="14" font-size="12" font-weight="800" fill="${mute}">${WD[dateOf(d.times[i0 + k]).getDay()]}</text>`;
  }
  // Wahrscheinlichkeit: Hilfslinien 50 % / 100 %
  [0, .5, 1].forEach(v => {
    o += `<line x1="${padL - step/2}" y1="${yPr(v)}" x2="${W - padR + step/2}" y2="${yPr(v)}" stroke="${line}" stroke-dasharray="${v === 0 ? '' : '3 4'}"/>`;
    o += `<text x="${W - 4}" y="${yPr(v) + 4}" text-anchor="end" font-size="11" font-weight="700" fill="${mute}">${v * 100} %</text>`;
  });
  o += `<text x="${padL - 14}" y="${yPrTop - 8}" font-size="12" font-weight="700" fill="${mute}">Wahrscheinlichkeit</text>`;
  const pts = S.map((s, k) => s.pr == null ? null : [x(k), yPr(s.pr)]).filter(Boolean);
  if(pts.length){
    o += `<path d="M${pts[0][0]},${yPrBot} L${pts.map(p => p.join(',')).join(' L')} L${pts[pts.length - 1][0]},${yPrBot}Z" fill="var(--rain)" opacity=".16"/>`;
    o += `<path d="M${pts.map(p => p.join(',')).join(' L')}" fill="none" stroke="var(--rain)" stroke-width="2.6" stroke-linejoin="round"/>`;
  }
  if(d.mos && d.models.includes('dwd_mosmix')){
    const mp = S.map((_, k) => { const v = d.mos.prob[i0 + k]; return v == null ? null : `${x(k)},${yPr(v)}`; });
    let path = '', pen = false;
    mp.forEach(pt => { if(pt){ path += (pen ? ' L' : ' M') + pt; pen = true; } else pen = false; });
    if(path) o += `<path d="${path}" fill="none" stroke="#0f9d58" stroke-width="2.2" stroke-dasharray="5 4"/>`;
  }
  S.forEach((s, k) => { if(k % 3 === 0 && s.pr != null && s.pr >= .05) o += `<text x="${x(k)}" y="${yPr(s.pr) - 7}" text-anchor="middle" font-size="12" font-weight="800" fill="var(--rain)">${Math.round(s.pr * 100)}</text>`; });
  // Menge
  o += `<line x1="${padL - step/2}" y1="${yMmBot}" x2="${W - padR + step/2}" y2="${yMmBot}" stroke="${line}"/>`;
  o += `<text x="${padL - 14}" y="${yMmTop - 12}" font-size="12" font-weight="700" fill="${mute}">Menge mm/h (Balken: Mittel, Strich: höchstes Modell)</text>`;
  S.forEach((s, k) => {
    if(s.pmax == null || s.pmax < RAIN_MM) return;
    const col = s.snow > 0.05 ? 'var(--snow)' : 'var(--rain)';
    const h = Math.max(2, yMmBot - yMm(s.p ?? 0));
    o += `<rect x="${x(k) - step * .34}" y="${yMmBot - h}" width="${step * .68}" height="${h}" rx="3" fill="${col}"/>`;
    o += `<line x1="${x(k) - step * .3}" y1="${yMm(s.pmax)}" x2="${x(k) + step * .3}" y2="${yMm(s.pmax)}" stroke="${col}" stroke-width="2" opacity=".6"/>`;
    if(s.p >= 0.2 && k % 2 === 0) o += `<text x="${x(k)}" y="${Math.min(yMmBot - h, yMm(s.pmax)) - 5}" text-anchor="middle" font-size="11" font-weight="800" fill="${col}">${fmt1(s.p)}</text>`;
  });
  S.forEach((s, k) => { if(k % 3 === 0) o += `<text x="${x(k)}" y="${yTime + 6}" text-anchor="middle" font-size="12" font-weight="700" fill="${mute}">${k === 0 ? 'Jetzt' : hh(d.times[i0 + k])}</text>`; });
  svg.innerHTML = o;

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
  $('rainHint').textContent = (useEns(d)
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
  const step = 30, padL = 22, padR = 30;
  const W = padL + padR + step * (N - 1), H = 300;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  const yTop = 34, yBot = 222, yArrow = 244, yTime = 288;
  const gMax = Math.max(75, ...S.map(s => (s.gust ?? 0) + 8));
  const y = v => yBot - Math.min(v, gMax) / gMax * (yBot - yTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';
  let o = '';
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  for(let k = 1; k < N; k++) if(hh(d.times[i0 + k]) === '00'){
    o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
    o += `<text x="${x(k) - step/2 + 5}" y="${yTop - 6}" font-size="12" font-weight="800" fill="${mute}">${WD[dateOf(d.times[i0 + k]).getDay()]}</text>`;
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
    o += `<text x="${W - 4}" y="${y(v) - 4}" text-anchor="end" font-size="11" font-weight="800" fill="${c.c}">${v}</text>`;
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
  S.forEach((s, k) => { if(k % 3 === 0) o += `<text x="${x(k)}" y="${yTime + 6}" text-anchor="middle" font-size="12" font-weight="700" fill="${mute}">${k === 0 ? 'Jetzt' : hh(d.times[i0 + k])}</text>`; });
  svg.innerHTML = o;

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

/* ----- Modell-Auswahl (Chips) ----- */
function renderChips(raw){
  const all = !sel || raw.models.every(id => sel.includes(id));
  $('chips').innerHTML = `<button class="chip${all ? ' on' : ''}" data-chip="all" aria-pressed="${all}">Alle</button>` +
    raw.models.map(id => {
      const m = MODELS.find(z => z.id === id), on = !all && sel.includes(id);
      return `<button class="chip${on ? ' on' : ''}" data-chip="${id}" aria-pressed="${on}"><span class="dot" style="background:${m.c}"></span>${esc(m.name)}</button>`;
    }).join('');
}

/* ----- Tagesliste ----- */
const DROP = '<svg class="drop" viewBox="0 0 12 16" aria-hidden="true"><path d="M6 1C6 1 1 7.5 1 10.5a5 5 0 0 0 10 0C11 7.5 6 1 6 1z" fill="currentColor"/></svg>';
function renderDays(d, todayStr, nowT){
  const start = Math.max(0, d.days.indexOf(todayStr));
  const list = [];
  for(let j = start; j < d.days.length; j++){ const s = dayStats(d, j); if(s.n) list.push({date: d.days[j], j, s}); }
  const lo = Math.min(...list.map(x => x.s.minLo)), hi = Math.max(...list.map(x => x.s.maxHi));
  const pct = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1);
  const open = store.get('wx.openDay', null);
  $('days').innerHTML = list.map(({date, j, s}) => {
    const dp = useEns(d) ? d.ens.dprob[j] : null;
    const share = dp != null ? dp : (s.pN ? s.wetN / s.pN : 0);
    const wet = s.p != null && s.p >= 0.1 && (share >= .1 || s.wetN > 0);
    const mid = wet
      ? `<span class="drain"><b>${fmt1(s.p)}</b>${DROP}<span>${Math.round(share * 100)} %</span></span>`
      : `<span class="dicon">${iconSVG(s.code, true)}</span>`;
    const isToday = date === todayStr && nowT != null;
    return `<li class="day">
      <button aria-expanded="${open === date}" data-day="${date}" aria-label="${dayName(date, todayStr)}, ${dayShort(date)}">
        <span class="dname">${date === todayStr ? 'Heute' : WD[dateOf(date).getDay()]}</span>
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
  const open = store.get('wx.openDay', null);
  const cols = list.map(({date, j, s}) => {
    const i0d = d.times.findIndex(t => t.startsWith(date));
    const dayC = modeCode(codesIn(i0d + 6, i0d + 17)) ?? s.code;
    const nightC = modeCode(codesIn(i0d + 18, i0d + 29));
    const dp = useEns(d) ? d.ens.dprob[j] : null;
    const share = dp != null ? dp : (s.pN ? s.wetN / s.pN : 0);
    const name = date === todayStr ? 'Heute' : `${WD[dateOf(date).getDay()]} ${dateOf(date).getDate()}.`;
    return `<button class="scol${open === date ? ' on' : ''}" data-day="${date}" aria-expanded="${open === date}" style="width:${colW}px">
      <span class="sname">${name}</span>
      <span class="sicons"><span>${iconSVG(dayC, true)}</span><span>${nightC != null ? iconSVG(nightC, false) : ''}</span></span>
      <span class="stemp">${r0(s.max)}° <i>|</i> ${r0(s.min)}°</span>
      <span class="sprob">${DROP}${Math.round(share * 100)} %</span>
      <span class="smm">${s.p != null && s.p >= 0.1 ? fmt1(s.p) + ' mm' : ''}</span>
    </button>`;
  }).join('');
  // Kurve über alle Tage
  const W = colW * list.length, H = 150, yTop = 14, yBot = 104, yPb = 146, yPt = 112;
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
  [.25, .5, .75].forEach(f => o += `<line x1="0" y1="${yTop + (yBot - yTop) * f}" x2="${W}" y2="${yTop + (yBot - yTop) * f}" stroke="${line}" stroke-dasharray="4 5"/>`);
  for(let c = 1; c < list.length; c++) o += `<line x1="${c * colW}" y1="0" x2="${c * colW}" y2="${H}" stroke="${line}"/>`;
  // Regenwahrscheinlichkeit als Fläche unten
  const pr = HS.map((h, k) => [x(iA + k), yPb - (rainP(d, iA + k, h) ?? 0) * (yPb - yPt)]);
  o += `<path d="M${pr[0][0]},${yPb} L${pr.map(q => q.join(',')).join(' L')} L${pr[pr.length - 1][0]},${yPb}Z" fill="var(--rain)" opacity=".22"/>`;
  o += `<path d="M${pr.map(q => q.join(',')).join(' L')}" fill="none" stroke="var(--rain)" stroke-width="1.5" opacity=".8"/>`;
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
  el.innerHTML = `<div class="strip scroll"><div class="scols" style="width:${W}px">${cols}</div>
    <svg class="schart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperaturverlauf und Regenwahrscheinlichkeit der nächsten Tage">${o}</svg></div>
    ${openItem ? dayDetail(d, openItem.j, openItem.s) : ''}`;
  el.querySelector('.strip').scrollLeft = prev;
}

function dayDetail(d, j, s){
  const rows = d.models.map((id, mi) => {
    const m = MODELS.find(z => z.id === id);
    if(s.perMax[mi] == null) return '';
    return `<tr><td><span class="dot" style="background:${m.c}"></span>${esc(m.name)}</td><td>${r0(s.perMin[mi])}°</td><td>${r0(s.perMax[mi])}°</td><td>${fmt1(s.perP[mi])}</td><td>${esc(cond(s.perCode[mi]).t)}</td></tr>`;
  }).join('');
  const sr = s.sunrise ? s.sunrise.slice(11, 16) : '–', ss = s.sunset ? s.sunset.slice(11, 16) : '–';
  const sun = s.sun != null ? `${fmt1(s.sun / 3600)} h Sonne · ` : '';
  return `<div class="ddetail"><p class="hint" style="margin:0 0 6px">${dayShort(d.days[j])} · ${esc(cond(s.code).t)} · ${sun}Sonne ${sr}–${ss} Uhr · Böen bis ${r0(s.gust)} km/h</p>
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
  for(let j = start; j < Math.min(d.days.length, start + 10); j++){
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
  ['Spanne und Einigkeit', 'Die helle Fläche in der Temperaturgrafik reicht vom kältesten bis zum wärmsten Modell. Je breiter, desto unsicherer. Der Abschnitt „Wie einig sind sich die Modelle?“ fasst das pro Tag zusammen.']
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
  $('modelList').innerHTML = MODELS.map(m => `<li><label><input type="checkbox" data-m="${m.id}" ${modelOn[m.id] ? 'checked' : ''}><span class="dot" style="background:${m.c}"></span><span>${esc(m.name)}<small>${esc(m.note)}${m.src === 'mosmix' && data?.mos?.station ? ` · Station ${esc(data.mos.station.name)} (${data.mos.station.dist} km)` : ''} · Gewicht ${wTxt(m.w[0])} / ${wTxt(m.w[1])}</small></span></label></li>`).join('');
}

/* ================= Events ================= */
$('locBtn').addEventListener('click', () => { renderFavs(); $('results').innerHTML = ''; $('search').value = ''; $('locDlg').showModal(); });
const openInfo = () => { renderInfo(); if($('setDlg').open) $('setDlg').close(); $('infoDlg').showModal(); };
$('infoBtn').addEventListener('click', openInfo);
$('infoLink').addEventListener('click', openInfo);
$('infoLink2').addEventListener('click', openInfo);
$('setBtn').addEventListener('click', () => { renderModels(); $('weighted').checked = weighted; $('setDlg').showModal(); });
$('refreshBtn').addEventListener('click', () => load(true));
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
$('modelList').addEventListener('change', e => {
  const id = e.target.dataset.m; if(!id) return;
  modelOn[id] = e.target.checked;
  if(!activeModels().length){ modelOn[id] = true; e.target.checked = true; return; }
  store.set('wx.models', modelOn);
});
$('weighted').addEventListener('change', e => { weighted = e.target.checked; store.set('wx.weighted', weighted); });
$('setDlg').addEventListener('close', () => load());
function showDayView(v){
  dayView = v === 'strip' ? 'strip' : 'list';
  store.set('wx.dayView', dayView);
  document.querySelectorAll('[data-dview]').forEach(b => { const on = b.dataset.dview === dayView; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('days').toggleAttribute('hidden', dayView !== 'list');
  $('daysStrip').toggleAttribute('hidden', dayView !== 'strip');
  $('dayHint').textContent = dayView === 'strip'
    ? 'Je Tag: Symbol für Tag und Nacht, Höchst | Tiefst, Regenwahrscheinlichkeit, Menge. Kurve = Temperatur, blaue Fläche = Regenwahrscheinlichkeit, graue Streifen = Nacht. Tippe auf einen Tag für die einzelnen Modelle.'
    : 'Tippe auf einen Tag, um die Werte der einzelnen Modelle zu sehen.';
  if(data) render(data);
}
$('dayViews').addEventListener('click', e => { const b = e.target.closest('[data-dview]'); if(b) showDayView(b.dataset.dview); });
$('daysStrip').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if(!b || !data) return;
  store.set('wx.openDay', store.get('wx.openDay', null) === b.dataset.day ? null : b.dataset.day);
  render(data);
});
showDayView(dayView);
$('days').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if(!b || !data) return;
  const day = b.dataset.day;
  store.set('wx.openDay', store.get('wx.openDay', null) === day ? null : day);
  render(data);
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
let tab = store.get('wx.tab', 'temp');
function showTab(t){
  tab = ['temp', 'rain', 'wind'].includes(t) ? t : 'temp';
  store.set('wx.tab', tab);
  document.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  ['temp', 'rain', 'wind'].forEach(x => $('pane-' + x).toggleAttribute('hidden', x !== tab));
  $('modelSwitch').toggleAttribute('hidden', tab !== 'temp');
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if(b) showTab(b.dataset.tab); });
showTab(tab);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') load(); });

/* ================= Start ================= */
$('showModels').checked = store.get('wx.showModels', false);
load();
if('serviceWorker' in navigator && location.protocol === 'https:'){
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
}
