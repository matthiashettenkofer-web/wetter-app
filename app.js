'use strict';
{
/* ================= Konfiguration ================= */
const MODELS = [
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
const RAIN_MM = 0.1;
const SHORT_H = 48;   // bis hierhin zählen die Regionalmodelle doppelt, danach ECMWF

/* ================= Speicher ================= */
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch{ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch{} }
};
let favs = store.get('wx.favs', [DEFAULT_LOC]);
if(!favs.length) favs = [DEFAULT_LOC];
let cur = store.get('wx.cur', 0);
if(cur >= favs.length) cur = 0;
let modelOn = store.get('wx.models', Object.fromEntries(MODELS.map(m => [m.id, m.on])));
let weighted = store.get('wx.weighted', true);
let data = null;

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

async function load(force = false){
  const loc = favs[cur];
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
    const res = await Promise.allSettled(models.map(m => fetchModel(loc, m.id)));
    const ok = [];
    res.forEach((r, i) => { if(r.status === 'fulfilled' && r.value?.hourly?.time) ok.push({m: models[i], d: r.value}); });
    if(!ok.length) throw new Error('Keine Daten');
    const merged = merge(ok);
    merged.at = Date.now();
    merged.sig = sig;
    merged.failed = res.map((r, i) => r.status === 'rejected' ? models[i].name : null).filter(Boolean);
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
  const base = ok.reduce((a, b) => b.d.hourly.time.length > a.d.hourly.time.length ? b : a);
  const times = base.d.hourly.time;
  const days = base.d.daily.time;
  const off = base.d.utc_offset_seconds || 0;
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
    off, times, days, H, D,
    elevation: base.d.elevation
  };
}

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
function render(d){
  data = d;
  const loc = favs[cur];
  $('locName').textContent = loc.name;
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
  let st = stampText(d);
  if(d.failed?.length) st += ` · nicht erreichbar: ${d.failed.join(', ')}`;
  $('stamp').textContent = st;

  renderLegend(d);
  drawHours(d, i0);
  renderDays(d, todayStr);
  renderAgree(d, todayStr);
}

/* Kurzfazit in einem Satz */
function summary(d, i0){
  const N = Math.min(12, d.times.length - i0);
  const hs = [];
  for(let k = 0; k < N; k++) hs.push({t: d.times[i0 + k], s: hourStats(d, i0 + k)});
  const parts = [];
  const nowWet = hs[0].s.agree >= .5;
  if(nowWet){
    const dry = hs.find(h => h.s.agree < .34);
    const isSnow = hs[0].s.snow > 0.05;
    parts.push(dry ? `${isSnow ? 'Schnee' : 'Niederschlag'} lässt gegen ${+hh(dry.t)} Uhr nach.` : `${isSnow ? 'Schneefall' : 'Niederschlag'} hält die nächsten ${N} Stunden an.`);
  }else{
    const wet = hs.find(h => h.s.agree >= .5);
    if(wet){
      const s = wet.s, kind = s.snow > 0.05 ? 'Schnee' : 'Regen';
      parts.push(`Ab etwa ${+hh(wet.t)} Uhr ${kind} wahrscheinlich (${s.wetN} von ${s.pN} Modellen).`);
    }else{
      const maybe = hs.find(h => h.s.agree > 0);
      parts.push(maybe ? `Weitgehend trocken, einzelne Modelle zeigen ab ${+hh(maybe.t)} Uhr etwas Niederschlag.` : `Die nächsten ${N} Stunden trocken.`);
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
  const step = 30, padL = 22, padR = 22;
  const W = padL + padR + step * (N - 1);
  const H = 360;
  svg.setAttribute('width', W);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => padL + k * step;
  // Bereiche (y)
  const yIconTop = 4, yTempTop = 70, yTempBot = 170, yRainTop = 196, yRainBot = 250, yWind = 276, yTime = 346;
  const showModels = $('showModels').checked;
  let lo = Math.min(...S.map(s => s.tmin ?? Infinity)), hi = Math.max(...S.map(s => s.tmax ?? -Infinity));
  if(!isFinite(lo)){ lo = 0; hi = 10; }
  if(hi - lo < 6){ const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
  const yT = v => yTempBot - (v - lo) / (hi - lo) * (yTempBot - yTempTop);
  const pMax = Math.max(2, ...S.map(s => s.pmax ?? 0));
  const yP = v => yRainBot - Math.min(v, pMax) / pMax * (yRainBot - yRainTop);
  const css = getComputedStyle(document.documentElement);
  const mute = css.getPropertyValue('--mute').trim() || '#667';
  const line = css.getPropertyValue('--line').trim() || '#ddd';

  let o = DEFS;
  // Nachtstunden schattieren
  S.forEach((s, k) => { if(!s.day) o += `<rect x="${x(k) - step/2}" y="0" width="${step}" height="${yTime - 12}" fill="var(--night)"/>`; });
  // Tageswechsel
  for(let k = 1; k < N; k++){
    if(hh(d.times[i0 + k]) === '00'){
      const dn = WD[dateOf(d.times[i0 + k]).getDay()];
      o += `<line x1="${x(k) - step/2}" y1="0" x2="${x(k) - step/2}" y2="${yTime - 12}" stroke="${line}" stroke-width="1.5"/>`;
      o += `<text x="${x(k) - step/2 + 5}" y="${yTempTop - 8}" font-size="12" font-weight="800" fill="${mute}">${dn}</text>`;
    }
  }
  // Symbole alle 3 h
  S.forEach((s, k) => { if(k % 3 === 0){ o += `<g transform="translate(${x(k) - 17} ${yIconTop}) scale(.31)">${iconSVG(s.code, s.day).replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(DEFS, '')}</g>`; } });
  // Spanne
  const band = S.map((s, k) => s.tmax == null ? null : [x(k), yT(s.tmax), yT(s.tmin)]).filter(Boolean);
  if(band.length){
    o += `<path d="M${band.map(b => `${b[0]},${b[1]}`).join(' L')} L${band.slice().reverse().map(b => `${b[0]},${b[2]}`).join(' L')}Z" fill="var(--temp)" opacity=".18"/>`;
  }
  // Einzelmodelle
  if(showModels){
    d.models.forEach((id, mi) => {
      const m = MODELS.find(z => z.id === id);
      const pts = S.map((s, k) => s.per[mi] == null ? null : `${x(k)},${yT(s.per[mi])}`);
      let path = '', pen = false;
      pts.forEach(p => { if(p){ path += (pen ? ' L' : ' M') + p; pen = true; } else pen = false; });
      if(path) o += `<path d="${path}" fill="none" stroke="${m.c}" stroke-width="1.6" opacity=".9"/>`;
    });
  }
  // Mittel
  const mpts = S.map((s, k) => s.t == null ? null : `${x(k)},${yT(s.t)}`).filter(Boolean);
  o += `<path d="M${mpts.join(' L')}" fill="none" stroke="var(--temp)" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  // Temperaturwerte alle 3 h
  S.forEach((s, k) => { if(k % 3 === 0 && s.t != null){
    o += `<circle cx="${x(k)}" cy="${yT(s.t)}" r="3.5" fill="var(--temp)"/>`;
    o += `<text x="${x(k)}" y="${yT(s.tmax ?? s.t) - 8}" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor">${r0(s.t)}°</text>`;
  }});
  // Niederschlag
  o += `<line x1="${padL - step/2}" y1="${yRainBot}" x2="${W}" y2="${yRainBot}" stroke="${line}"/>`;
  o += `<text x="${padL - 14}" y="${yRainTop - 6}" font-size="12" font-weight="700" fill="${mute}">Niederschlag mm/h</text>`;
  S.forEach((s, k) => {
    if(s.p != null && s.pmax >= RAIN_MM){
      const op = .25 + .75 * s.agree;
      const col = s.snow > 0.05 ? 'var(--snow)' : 'var(--rain)';
      const hgt = Math.max(2, yRainBot - yP(s.p));
      o += `<rect x="${x(k) - step*.35}" y="${yRainBot - hgt}" width="${step*.7}" height="${hgt}" rx="3" fill="${col}" opacity="${op.toFixed(2)}"/>`;
      if(s.p >= 0.3 && k % 2 === 0) o += `<text x="${x(k)}" y="${yRainBot - hgt - 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${col}">${fmt1(s.p)}</text>`;
    }
  });
  // Wind alle 3 h
  o += `<text x="${padL - 14}" y="${yWind - 14}" font-size="12" font-weight="700" fill="${mute}">Wind / Böen km/h</text>`;
  S.forEach((s, k) => { if(k % 3 === 0 && s.wind != null){
    const strong = (s.gust ?? 0) >= 50;
    o += `<g transform="translate(${x(k)} ${yWind + 6}) rotate(${(s.dir ?? 0) + 180})"><path d="M0 -7 L4.5 5 L0 2.5 L-4.5 5Z" fill="${strong ? 'var(--gust)' : mute}"/></g>`;
    o += `<text x="${x(k)}" y="${yWind + 30}" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${r0(s.wind)}</text>`;
    o += `<text x="${x(k)}" y="${yWind + 30}" dy="14" text-anchor="middle" font-size="11" font-weight="700" fill="${strong ? 'var(--gust)' : mute}">${r0(s.gust)}</text>`;
  }});
  // Uhrzeiten
  S.forEach((s, k) => { if(k % 3 === 0){
    const lbl = k === 0 ? 'Jetzt' : hh(d.times[i0 + k]);
    o += `<text x="${x(k)}" y="${yTime + 6}" text-anchor="middle" font-size="12" font-weight="700" fill="${mute}">${lbl}</text>`;
  }});
  svg.innerHTML = o;
}

/* ----- Tagesliste ----- */
function renderDays(d, todayStr){
  const start = Math.max(0, d.days.indexOf(todayStr));
  const list = [];
  for(let j = start; j < d.days.length; j++){ const s = dayStats(d, j); if(s.n) list.push({date: d.days[j], j, s}); }
  const lo = Math.min(...list.map(x => x.s.minLo)), hi = Math.max(...list.map(x => x.s.maxHi));
  const pct = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1);
  const open = store.get('wx.openDay', null);
  $('days').innerHTML = list.map(({date, j, s}) => {
    const rain = s.wetN > 0 ? `${fmt1(s.p)} mm<small>${s.wetN}/${s.pN} Mod.</small>` : `<small>trocken</small>`;
    return `<li class="day">
      <button aria-expanded="${open === date}" data-day="${date}">
        <span class="dname">${dayName(date, todayStr)}<small>${dayShort(date)}</small></span>
        <span class="dicon">${iconSVG(s.code, true)}</span>
        <span class="drain">${rain}</span>
        <span class="dmin">${r0(s.min)}°</span>
        <span class="range" title="Spanne der Modelle: Tiefst ${r0(s.minLo)}…${r0(s.minHi)}°, Höchst ${r0(s.maxLo)}…${r0(s.maxHi)}°">
          <span class="spread" style="left:${pct(s.minLo)}%;width:${(pct(s.maxHi) - pct(s.minLo)).toFixed(1)}%;background:linear-gradient(90deg,${tCol(s.minLo)},${tCol(s.maxHi)})"></span>
          <span class="mean" style="left:${pct(s.min)}%;width:${Math.max(2, pct(s.max) - pct(s.min)).toFixed(1)}%;background:linear-gradient(90deg,${tCol(s.min)},${tCol(s.max)})"></span>
        </span>
        <span class="dmax">${r0(s.max)}°</span>
      </button>
      ${open === date ? dayDetail(d, j, s) : ''}
    </li>`;
  }).join('');
}
function dayDetail(d, j, s){
  const rows = d.models.map((id, mi) => {
    const m = MODELS.find(z => z.id === id);
    if(s.perMax[mi] == null) return '';
    return `<tr><td><span class="dot" style="background:${m.c}"></span>${esc(m.name)}</td><td>${r0(s.perMin[mi])}°</td><td>${r0(s.perMax[mi])}°</td><td>${fmt1(s.perP[mi])}</td><td>${esc(cond(s.perCode[mi]).t)}</td></tr>`;
  }).join('');
  const sr = s.sunrise ? s.sunrise.slice(11, 16) : '–', ss = s.sunset ? s.sunset.slice(11, 16) : '–';
  const sun = s.sun != null ? `${fmt1(s.sun / 3600)} h Sonne · ` : '';
  return `<div class="ddetail"><p class="hint" style="margin:0 0 6px">${sun}Sonne ${sr}–${ss} Uhr · Böen bis ${r0(s.gust)} km/h</p>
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
  $('agree').innerHTML = rows.join('') + `<p class="hint">Bewertet, wie weit die Höchstwerte der ${d.models.length} Modelle auseinanderliegen und ob sie sich einig sind, ob es regnet. Je weiter in der Zukunft, desto größer meist die Streuung.</p>`;
}

/* ================= Orte ================= */
function renderFavs(){
  $('favList').innerHTML = favs.map((f, i) => `<li>
    <button class="pick${i === cur ? ' cur' : ''}" data-i="${i}">${esc(f.name)}<small>${esc(f.sub || '')}</small></button>
    ${favs.length > 1 ? `<button class="del" data-del="${i}" aria-label="${esc(f.name)} entfernen">✕</button>` : ''}
  </li>`).join('');
}
function selectLoc(i){
  cur = i; store.set('wx.cur', cur);
  $('locDlg').close();
  $('locName').textContent = favs[cur].name;
  load();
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

/* ================= Einstellungen ================= */
const wTxt = w => String(w).replace('.', ',') + '×';
function renderModels(){
  $('modelList').innerHTML = MODELS.map(m => `<li><label><input type="checkbox" data-m="${m.id}" ${modelOn[m.id] ? 'checked' : ''}><span class="dot" style="background:${m.c}"></span><span>${esc(m.name)}<small>${esc(m.note)} · Gewicht ${wTxt(m.w[0])} / ${wTxt(m.w[1])}</small></span></label></li>`).join('');
}

/* ================= Events ================= */
$('locBtn').addEventListener('click', () => { renderFavs(); $('results').innerHTML = ''; $('search').value = ''; $('locDlg').showModal(); });
$('setBtn').addEventListener('click', () => { renderModels(); $('weighted').checked = weighted; $('setDlg').showModal(); });
$('refreshBtn').addEventListener('click', () => load(true));
$('showModels').addEventListener('change', () => { store.set('wx.showModels', $('showModels').checked); if(data){ renderLegend(data); const i0 = Math.max(0, data.times.findIndex(t => t.slice(0, 13) === localNowKey(data.off))); drawHours(data, i0); } });
$('favList').addEventListener('click', e => {
  const p = e.target.closest('[data-i]'), dl = e.target.closest('[data-del]');
  if(dl){ const i = +dl.dataset.del; favs.splice(i, 1); if(cur >= i && cur > 0) cur--; store.set('wx.favs', favs); store.set('wx.cur', cur); renderFavs(); load(); }
  else if(p) selectLoc(+p.dataset.i);
});
$('search').addEventListener('input', e => { clearTimeout(searchTimer); searchTimer = setTimeout(() => search(e.target.value), 300); });
$('results').addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if(!b) return;
  const x = lastResults[+b.dataset.r];
  addLoc({name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude});
});
$('gpsBtn').addEventListener('click', () => {
  if(!navigator.geolocation){ $('gpsBtn').textContent = 'Standort nicht verfügbar'; return; }
  $('gpsBtn').textContent = 'Suche Standort …';
  navigator.geolocation.getCurrentPosition(p => {
    $('gpsBtn').textContent = 'Meinen Standort verwenden';
    addLoc({name: 'Mein Standort', sub: `${p.coords.latitude.toFixed(3)}, ${p.coords.longitude.toFixed(3)}`, lat: p.coords.latitude, lon: p.coords.longitude});
  }, () => { $('gpsBtn').textContent = 'Standort nicht freigegeben'; }, {timeout: 10000, maximumAge: 600000});
});
$('modelList').addEventListener('change', e => {
  const id = e.target.dataset.m; if(!id) return;
  modelOn[id] = e.target.checked;
  if(!activeModels().length){ modelOn[id] = true; e.target.checked = true; return; }
  store.set('wx.models', modelOn);
});
$('weighted').addEventListener('change', e => { weighted = e.target.checked; store.set('wx.weighted', weighted); });
$('setDlg').addEventListener('close', () => load());
$('days').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if(!b || !data) return;
  const day = b.dataset.day;
  store.set('wx.openDay', store.get('wx.openDay', null) === day ? null : day);
  const i0 = Math.max(0, data.times.findIndex(t => t.slice(0, 13) === localNowKey(data.off)));
  renderDays(data, data.times[i0].slice(0, 10));
});
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') load(); });

/* ================= Start ================= */
$('showModels').checked = store.get('wx.showModels', false);
load();
if('serviceWorker' in navigator && location.protocol === 'https:'){
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
}
