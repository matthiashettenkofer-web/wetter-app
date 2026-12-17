// Wetter-Widget für Scriptable (iPhone/iPad)
// Zeigt das gewichtete Mittel mehrerer Wettermodelle – wie die Wetter-App.
// Größen: klein, mittel, groß sowie Sperrbildschirm (rund, rechteckig, Textzeile).
//
// Widget-Parameter (lange auf das Widget drücken → „Widget bearbeiten“ → Parameter):
//   leer                 → aktueller Standort per GPS (sonst Egmating)
//   Egmating             → fester Ort aus der Liste unten
//   48.06,11.65,Taufkirchen → beliebiger Ort (Breite, Länge, Name)
//   Ausblick             → mittleres Widget: links die nächsten Stunden, rechts die nächsten 4 Tage
//   Egmating; Ausblick   → beides kombiniert (mit Semikolon trennen)
//
// Daten: Open-Meteo.com (CC BY 4.0), Modelle von DWD, ECMWF, MeteoSwiss, GeoSphere Austria, Météo-France, UK Met Office.

const APP_URL = 'https://matthiashettenkofer-web.github.io/wetter-app/';
const PLACES = {
  egmating: {name: 'Egmating', lat: 48.0036, lon: 11.7969},
  taufkirchen: {name: 'Taufkirchen', lat: 48.0486, lon: 11.6172},
};
const FALLBACK = PLACES.egmating;

// Modelle und Gewichte wie in der App: [erste 48 Stunden, danach]
const MODELS = [
  {id: 'dwd_icon_seamless',        w: [2, 1]},
  {id: 'ecmwf_ifs',                w: [1, 2]},
  {id: 'meteoswiss_icon_seamless', w: [2, 1]},
  {id: 'geosphere_seamless',       w: [2, 1]},
  {id: 'meteofrance_seamless',     w: [1, 1]},
  {id: 'ukmo_seamless',            w: [1, 1]},
];
const SHORT_H = 48, RAIN_MM = 0.1, DAY_RAIN_MM = 0.3;
const HOURLY = 'temperature_2m,precipitation,weather_code,is_day';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset';

/* ---------- Farben (eigener Himmel-Hintergrund, damit es hell und dunkel gleich gut aussieht) ---------- */
const C = {
  ink: new Color('#ffffff'),
  mute: new Color('#ffffff', 0.72),
  faint: new Color('#ffffff', 0.18),
  faint2: new Color('#ffffff', 0.45),
  temp: new Color('#ffb36b'),
  rain: new Color('#7cc4ff'),
  rainBar: new Color('#7cc4ff', 0.85),
};
const SKY = {
  'day-clear':   ['#3d8bd9', '#1f5fae'],
  'day-cloud':   ['#5f7a96', '#3e566f'],
  'day-rain':    ['#4a6582', '#2c3f57'],
  'day-snow':    ['#7f93ad', '#53657e'],
  'day-storm':   ['#4b4f6b', '#2a2c40'],
  'night-clear': ['#1b2a4a', '#0c1426'],
  'night-cloud': ['#273246', '#141b29'],
  'night-rain':  ['#22304a', '#101827'],
  'night-snow':  ['#2f3b52', '#182031'],
  'night-storm': ['#25233a', '#121120'],
};

/* ---------- Wetterzustand (gleiche Texte wie in der App) ---------- */
function cond(code){
  if(code == null) return {t: '–', k: 'cloud'};
  if(code === 0) return {t: 'Klar', k: 'clear'};
  if(code === 1) return {t: 'Überwiegend klar', k: 'mostly'};
  if(code === 2) return {t: 'Teils bewölkt', k: 'partly'};
  if(code === 3) return {t: 'Bedeckt', k: 'cloud'};
  if(code === 45 || code === 48) return {t: 'Nebel', k: 'fog'};
  if(code >= 51 && code <= 55) return {t: 'Nieselregen', k: 'drizzle'};
  if(code === 56 || code === 57) return {t: 'Gefrierender Niesel', k: 'sleet'};
  if(code === 61) return {t: 'Leichter Regen', k: 'drizzle'};
  if(code === 63) return {t: 'Regen', k: 'rain'};
  if(code === 65) return {t: 'Starker Regen', k: 'rain'};
  if(code === 66 || code === 67) return {t: 'Gefrierender Regen', k: 'sleet'};
  if(code === 71) return {t: 'Leichter Schneefall', k: 'snow'};
  if(code === 73) return {t: 'Schneefall', k: 'snow'};
  if(code === 75 || code === 77) return {t: 'Starker Schneefall', k: 'snow'};
  if(code === 80) return {t: 'Leichte Schauer', k: 'shower'};
  if(code === 81 || code === 82) return {t: 'Regenschauer', k: 'shower'};
  if(code === 85 || code === 86) return {t: 'Schneeschauer', k: 'snow'};
  if(code === 68 || code === 69) return {t: 'Schneeregen', k: 'sleet'};
  if(code === 96 || code === 99) return {t: 'Gewitter mit Hagel', k: 'storm'};
  if(code >= 95) return {t: 'Gewitter', k: 'storm'};
  return {t: 'Bewölkt', k: 'cloud'};
}
function symbolName(k, day){
  const m = {
    clear: day ? 'sun.max.fill' : 'moon.stars.fill',
    mostly: day ? 'sun.max.fill' : 'moon.fill',
    partly: day ? 'cloud.sun.fill' : 'cloud.moon.fill',
    cloud: 'cloud.fill', fog: 'cloud.fog.fill', drizzle: 'cloud.drizzle.fill', rain: 'cloud.rain.fill',
    shower: day ? 'cloud.sun.rain.fill' : 'cloud.moon.rain.fill',
    sleet: 'cloud.sleet.fill', snow: 'cloud.snow.fill', storm: 'cloud.bolt.rain.fill',
  };
  return m[k] || 'cloud.fill';
}
function skyKey(k, day){
  const g = {clear: 'clear', mostly: 'clear', partly: 'cloud', cloud: 'cloud', fog: 'cloud', drizzle: 'rain', rain: 'rain',
    shower: 'rain', sleet: 'rain', snow: 'snow', storm: 'storm'}[k] || 'cloud';
  return (day ? 'day-' : 'night-') + g;
}

/* ---------- Rechnen ---------- */
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const r0 = v => v == null ? '–' : String(Math.round(v)).replace('-', '−');
const fmt1 = v => v.toFixed(1).replace('.', ',');
const dateOf = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
function wmean(vs, ws){ let s = 0, n = 0; vs.forEach((v, k) => { if(v != null && !Number.isNaN(v)){ s += v * ws[k]; n += ws[k]; } }); return n ? s / n : null; }
function wmode(codes, ws){
  const cnt = {}; codes.forEach((c, k) => { if(c != null) cnt[c] = (cnt[c] || 0) + ws[k]; });
  let best = null, bc = -1;
  for(const [c, n] of Object.entries(cnt)){ const ci = +c; if(n > bc + 1e-9 || (Math.abs(n - bc) < 1e-9 && ci > best)){ best = ci; bc = n; } }
  return best;
}
const weights = lead => MODELS.map(m => m.w[lead < SHORT_H ? 0 : 1]);

function analyse(raw){
  const H = raw.hourly, D = raw.daily;
  const col = (src, v) => MODELS.map(m => src[`${v}_${m.id}`] || []);
  const nowKey = new Date(Date.now() + raw.utc_offset_seconds * 1000).toISOString().slice(0, 13);
  let i0 = H.time.findIndex(t => t.slice(0, 13) === nowKey); if(i0 < 0) i0 = 0;
  const T = col(H, 'temperature_2m'), P = col(H, 'precipitation'), WC = col(H, 'weather_code'), DY = col(H, 'is_day');
  const hours = [];
  for(let i = i0; i < Math.min(H.time.length, i0 + 30); i++){
    const W = weights(i - i0);
    const t = T.map(a => a[i] ?? null), has = t.map(v => v != null);
    const pick = arr => arr.map((a, k) => has[k] ? (a[i] ?? null) : null);
    const p = pick(P);
    let wet = 0, ws = 0; p.forEach((v, k) => { if(v != null){ ws += W[k]; if(v >= RAIN_MM) wet += W[k]; } });
    const dy = pick(DY).filter(v => v != null);
    hours.push({time: H.time[i], t: wmean(t, W), p: wmean(p, W) ?? 0, prob: ws ? wet / ws : 0,
      code: wmode(pick(WC), W), day: dy.length ? dy.reduce((a, b) => a + b, 0) / dy.length >= .5 : true});
  }
  const today = H.time[i0].slice(0, 10);
  const j0 = Math.max(0, D.time.indexOf(today));
  const MX = col(D, 'temperature_2m_max'), MN = col(D, 'temperature_2m_min'), PS = col(D, 'precipitation_sum'), DC = col(D, 'weather_code');
  const days = [];
  for(let j = j0; j < D.time.length; j++){
    const W = weights((j - j0) * 24 + 12);
    const ps = PS.map(a => a[j] ?? null), pv = ps.filter(v => v != null);
    days.push({date: D.time[j], max: wmean(MX.map(a => a[j] ?? null), W), min: wmean(MN.map(a => a[j] ?? null), W),
      p: wmean(ps, W) ?? 0, prob: pv.length ? pv.filter(v => v >= DAY_RAIN_MM).length / pv.length : 0,
      code: wmode(DC.map(a => a[j] ?? null), W),
      sunrise: (D[`sunrise_${MODELS[0].id}`] || [])[j], sunset: (D[`sunset_${MODELS[0].id}`] || [])[j]});
  }
  return {hours, days: days.filter(d => d.max != null)};
}

// Kurzer Satz zum Regen in den nächsten Stunden
function rainLine(hours){
  const next = hours.slice(0, 12);
  const wetNow = next[0] && next[0].prob >= .5 && next[0].p >= RAIN_MM;
  if(wetNow){
    const end = next.findIndex(h => h.prob < .5);
    return end < 0 ? 'Nass bis auf Weiteres' : `Nass bis ${next[end].time.slice(11, 13)} Uhr`;
  }
  const k = next.findIndex(h => h.prob >= .5);
  if(k >= 0) return `Regen ab ${next[k].time.slice(11, 13)} Uhr · ${Math.round(next[k].prob * 100)}\u00a0%`;
  const maxP = Math.max(...next.map(h => h.prob));
  return maxP >= .2 ? `Schauer möglich · ${Math.round(maxP * 100)}\u00a0%` : 'Trocken in den nächsten 12 h';
}

/* ---------- Ort und Daten ---------- */
// Parameter: Ort und/oder Darstellung, getrennt durch Semikolon
const PARTS = (args.widgetParameter || '').split(';').map(s => s.trim()).filter(Boolean);
const isLayout = t => /^(ausblick|tage|outlook)$/i.test(t);
const LAYOUT = PARTS.some(isLayout) ? 'outlook' : 'now';
async function getPlace(){
  const par = PARTS.find(t => !isLayout(t)) || '';
  if(par){
    const known = PLACES[par.toLowerCase()];
    if(known) return {...known, gps: false};
    const [a, b, ...n] = par.split(',').map(s => s.trim());
    if(!Number.isNaN(parseFloat(a)) && !Number.isNaN(parseFloat(b))) return {lat: parseFloat(a), lon: parseFloat(b), name: n.join(', ') || 'Ort', gps: false};
  }
  try{
    Location.setAccuracyToThreeKilometers();
    const loc = await Location.current();
    let name = 'Hier';
    try{ const g = await Location.reverseGeocode(loc.latitude, loc.longitude, 'de'); name = g?.[0]?.locality || g?.[0]?.subLocality || name; }catch(e){}
    return {lat: loc.latitude, lon: loc.longitude, name, gps: true};
  }catch(e){
    return {...FALLBACK, gps: false};
  }
}

const fm = FileManager.local();
const cachePath = key => fm.joinPath(fm.cacheDirectory(), `wetter-widget-${key}.json`);

async function getData(place){
  const key = `${place.lat.toFixed(2)}_${place.lon.toFixed(2)}`;
  const url = 'https://api.open-meteo.com/v1/forecast?' + [
    `latitude=${place.lat.toFixed(4)}`, `longitude=${place.lon.toFixed(4)}`,
    `hourly=${HOURLY}`, `daily=${DAILY}`, `models=${MODELS.map(m => m.id).join(',')}`,
    'timezone=auto', 'forecast_days=8',
  ].join('&');
  try{
    const req = new Request(url); req.timeoutInterval = 20;
    const raw = await req.loadJSON();
    if(!raw.hourly || !raw.hourly.time) throw new Error(raw.reason || 'Keine Daten');
    raw.fetchedAt = Date.now();
    fm.writeString(cachePath(key), JSON.stringify(raw));
    return {raw, stale: false};
  }catch(e){
    if(fm.fileExists(cachePath(key))) return {raw: JSON.parse(fm.readString(cachePath(key))), stale: true};
    throw e;
  }
}

/* ---------- Bausteine ---------- */
function text(stack, str, size, opt = {}){
  const t = stack.addText(str);
  t.font = opt.weight === 'heavy' ? Font.heavySystemFont(size) : opt.weight === 'bold' ? Font.boldSystemFont(size)
    : opt.weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.mediumSystemFont(size);
  t.textColor = opt.color || C.ink;
  t.lineLimit = opt.lines || 1;
  t.minimumScaleFactor = opt.scale || .6;   // lieber etwas kleiner als „…“
  return t;
}
function symbol(stack, name, size, color){
  const s = SFSymbol.named(name) || SFSymbol.named('cloud.fill');
  s.applyFont(Font.systemFont(size));
  const im = stack.addImage(s.image);
  im.imageSize = new Size(size, size);
  if(color) im.tintColor = color;
  return im;
}
const hhmm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function header(w, place, data, size = 12){
  const s = w.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = 3;
  if(place.gps) symbol(s, 'location.fill', size - 2, C.mute);
  text(s, place.name, size, {weight: 'bold', scale: .7});
  s.addSpacer();
  text(s, (data.stale ? '⚠︎ ' : '') + hhmm(data.raw.fetchedAt), size - 2, {color: C.mute});
}

// 12-Stunden-Grafik: Temperaturkurve oben, Regenbalken unten
function hourChart(hours, width, height){
  const n = Math.min(12, hours.length), hs = hours.slice(0, n);
  const dc = new DrawContext(); dc.size = new Size(width, height); dc.opaque = false; dc.respectScreenScale = true;
  const top = 14, labelH = 13, rainH = 16, chartB = height - labelH - rainH - 4;
  const step = width / n, x = k => step * k + step / 2;
  const ts = hs.map(h => h.t).filter(v => v != null);
  const lo = Math.min(...ts), hi = Math.max(...ts), span = Math.max(hi - lo, 3);
  const y = t => chartB - (t - lo) / span * (chartB - top - 4);
  // Regen: Balken nach Menge, Deckkraft nach Wahrscheinlichkeit
  hs.forEach((h, k) => {
    const bh = h.p >= RAIN_MM ? Math.max(2, Math.min(1, h.p / 3) * rainH) : 0;
    if(bh){ dc.setFillColor(new Color('#7cc4ff', 0.35 + 0.6 * h.prob)); dc.fillRect(new Rect(x(k) - step * .32, height - labelH - bh, step * .64, bh)); }
  });
  dc.setFillColor(C.faint); dc.fillRect(new Rect(0, height - labelH, width, 1));
  // Temperatur
  const path = new Path(); let started = false;
  hs.forEach((h, k) => { if(h.t == null) return; const p = new Point(x(k), y(h.t)); if(!started){ path.move(p); started = true; } else path.addLine(p); });
  dc.addPath(path); dc.setStrokeColor(C.temp); dc.setLineWidth(2.5); dc.strokePath();
  dc.setFont(Font.boldSystemFont(10)); dc.setTextColor(C.ink); dc.setTextAlignedCenter();
  hs.forEach((h, k) => {
    if(h.t == null) return;
    dc.setFillColor(C.temp); dc.fillEllipse(new Rect(x(k) - 2.5, y(h.t) - 2.5, 5, 5));
    if(k % 2 === 0) dc.drawTextInRect(r0(h.t) + '°', new Rect(Math.min(Math.max(x(k) - 16, 0), width - 32), y(h.t) - 15, 32, 12));
  });
  dc.setFont(Font.mediumSystemFont(9)); dc.setTextColor(C.mute);
  const lab = (t, k, yy, hh) => dc.drawTextInRect(t, new Rect(Math.min(Math.max(x(k) - 16, 0), width - 32), yy, 32, hh));   // nicht über den Rand
  hs.forEach((h, k) => { if(k % 2 === 0) lab(k === 0 ? 'Jetzt' : h.time.slice(11, 13), k, height - labelH + 2, 11); });
  return dc.getImage();
}

function nowBlock(stack, a, compact){
  const h = a.hours[0], d = a.days[0], c = cond(h.code);
  const row = stack.addStack(); row.layoutHorizontally(); row.centerAlignContent(); row.spacing = 6;
  text(row, r0(h.t) + '°', compact ? 34 : 38, {weight: 'heavy'});
  symbol(row, symbolName(c.k, h.day), compact ? 24 : 28, C.ink);
  stack.addSpacer(2);
  text(stack, c.t, 13, {weight: 'semibold', scale: .7});
  text(stack, `↑ ${r0(d.max)}°  ↓ ${r0(d.min)}°`, 12, {color: C.mute});
  stack.addSpacer(3);
  const rl = text(stack, rainLine(a.hours), 11, {color: C.rain, weight: 'semibold', lines: 2, scale: .7});
  return rl;
}

function dayRows(w, a, n){
  const days = a.days.slice(0, n);
  const lo = Math.min(...days.map(d => d.min)), hi = Math.max(...days.map(d => d.max)), span = Math.max(hi - lo, 1);
  const BAR = 90;
  days.forEach((d, j) => {
    const r = w.addStack(); r.layoutHorizontally(); r.centerAlignContent(); r.spacing = 6;
    const name = r.addStack(); name.size = new Size(44, 0); text(name, j === 0 ? 'Heute' : WD[dateOf(d.date).getDay()], 13, {weight: 'bold'});
    const ic = r.addStack(); ic.size = new Size(24, 0); symbol(ic, symbolName(cond(d.code).k, true), 17, C.ink);
    const pr = r.addStack(); pr.size = new Size(40, 0);
    if(d.prob >= .2) text(pr, Math.round(d.prob * 100) + '\u00a0%', 11, {color: C.rain, weight: 'semibold'});
    r.addSpacer();
    const mn = r.addStack(); mn.size = new Size(30, 0); text(mn, r0(d.min) + '°', 13, {color: C.mute});
    // Temperaturspanne als Balken
    const dc = new DrawContext(); dc.size = new Size(BAR, 6); dc.opaque = false; dc.respectScreenScale = true;
    dc.setFillColor(C.faint); dc.fillRect(new Rect(0, 0, BAR, 6));
    const x0 = (d.min - lo) / span * BAR, x1 = (d.max - lo) / span * BAR;
    dc.setFillColor(C.temp); dc.fillRect(new Rect(x0, 0, Math.max(4, x1 - x0), 6));
    const im = r.addImage(dc.getImage()); im.imageSize = new Size(BAR, 6); im.cornerRadius = 3;
    const mx = r.addStack(); mx.size = new Size(30, 0); mx.addSpacer(); text(mx, r0(d.max) + '°', 13, {weight: 'bold'});
    if(j < days.length - 1) w.addSpacer(5);
  });
}

function background(w, a){
  const h = a.hours[0], c = cond(h.code), [c1, c2] = SKY[skyKey(c.k, h.day)];
  const g = new LinearGradient(); g.colors = [new Color(c1), new Color(c2)]; g.locations = [0, 1];
  w.backgroundGradient = g;
}

/* ---------- Widgets je Größe ---------- */
// Mittleres Widget „Ausblick“: links alle 2 Stunden, rechts die nächsten 4 Tage.
// Symbol und Temperatur stehen höher, je wärmer es ist (eigener Maßstab je Hälfte).
const SUN_TINT = new Color('#ffd36b');
function colSymbol(stack, k, day, size){
  const sunny = day && (k === 'clear' || k === 'mostly');
  symbol(stack, symbolName(k, day), size, sunny ? SUN_TINT : C.ink);
}
// Zentrieren über eine feste Breite: flexible Abstände sind in Scriptable mindestens ~8 pt breit und würden den Text kürzen
let COL_W = 37;
function centered(col, fn){ const r = col.addStack(); r.layoutHorizontally(); r.centerAlignContent(); r.size = new Size(COL_W, 0); const el = fn(r); if(el?.centerAlignText) el.centerAlignText(); return r; }
function probText(row, p){
  const v = Math.round(p * 100);
  return text(row, v + '\u00a0%', 11, {weight: 'semibold', color: v >= 20 ? C.rain : C.faint2});
}
function outlook(place, data, a){
  const w = new ListWidget(); background(w, a); w.setPadding(10, 8, 10, 8);
  const OFF = 30, COLW = 37; COL_W = COLW;   // 8 Spalten passen auch auf schmale iPhones
  const row = w.addStack(); row.layoutHorizontally(); row.spacing = 6;
  // Stunden
  const hs = [0, 2, 4, 6].map(k => a.hours[k]).filter(Boolean);
  const ht = hs.map(h => h.t).filter(v => v != null), hlo = Math.min(...ht), hhi = Math.max(...ht), hsp = Math.max(hhi - hlo, 4);
  const left = row.addStack(); left.layoutHorizontally(); left.setPadding(4, 2, 4, 2);
  hs.forEach((h, k) => {
    const col = left.addStack(); col.layoutVertically(); col.size = new Size(COLW, 0);
    centered(col, r => text(r, k === 0 ? 'Jetzt' : h.time.slice(11, 13), 12, {color: C.mute, weight: 'semibold'}));
    col.addSpacer(4 + Math.round((hhi - (h.t ?? hhi)) / hsp * OFF));
    centered(col, r => colSymbol(r, cond(h.code).k, h.day, 22));
    col.addSpacer(2);
    centered(col, r => text(r, r0(h.t) + '°', 15, {weight: 'bold'}));
    col.addSpacer();
    centered(col, r => probText(r, h.prob));
  });
  // Tage
  const ds = a.days.slice(0, 4);
  const dlo = Math.min(...ds.map(d => d.max)), dhi = Math.max(...ds.map(d => d.max)), dsp = Math.max(dhi - dlo, 4);
  const right = row.addStack(); right.layoutHorizontally(); right.setPadding(4, 2, 4, 2);
  right.backgroundColor = new Color('#000000', 0.16); right.cornerRadius = 16;
  ds.forEach((d, j) => {
    const col = right.addStack(); col.layoutVertically(); col.size = new Size(COLW, 0);
    centered(col, r => text(r, j === 0 ? 'Heute' : WD[dateOf(d.date).getDay()], 12, {color: C.mute, weight: 'semibold', scale: .8}));
    col.addSpacer(4 + Math.round((dhi - d.max) / dsp * OFF));
    centered(col, r => colSymbol(r, cond(d.code).k, true, 22));
    col.addSpacer(2);
    centered(col, r => text(r, r0(d.max) + '°', 15, {weight: 'bold'}));
    centered(col, r => text(r, r0(d.min) + '°', 13, {color: C.mute}));
    col.addSpacer();
    centered(col, r => probText(r, d.prob));
  });
  if(data.stale){ w.addSpacer(2); const s = w.addStack(); s.addSpacer(); text(s, '⚠︎ Stand ' + hhmm(data.raw.fetchedAt), 9, {color: C.mute}); }
  return w;
}

function small(place, data, a){
  const w = new ListWidget(); background(w, a); w.setPadding(14, 14, 12, 14);
  header(w, place, data, 12); w.addSpacer(4);
  nowBlock(w, a, true);
  w.addSpacer();
  return w;
}
function medium(place, data, a){
  const w = new ListWidget(); background(w, a); w.setPadding(14, 16, 10, 16);
  header(w, place, data, 12); w.addSpacer(4);
  const row = w.addStack(); row.layoutHorizontally(); row.spacing = 10;
  const left = row.addStack(); left.layoutVertically(); left.size = new Size(118, 0);
  nowBlock(left, a, true);
  const right = row.addStack(); right.layoutVertically();
  const im = right.addImage(hourChart(a.hours, 180, 100)); im.imageSize = new Size(180, 100);
  w.addSpacer();
  return w;
}
function large(place, data, a){
  const w = new ListWidget(); background(w, a); w.setPadding(16, 16, 14, 16);
  header(w, place, data, 13); w.addSpacer(6);
  const row = w.addStack(); row.layoutHorizontally(); row.spacing = 10;
  const left = row.addStack(); left.layoutVertically(); left.size = new Size(118, 0);
  nowBlock(left, a, false);
  const right = row.addStack(); right.layoutVertically();
  const im = right.addImage(hourChart(a.hours, 180, 108)); im.imageSize = new Size(180, 108);
  w.addSpacer(10);
  const line = w.addStack(); line.backgroundColor = C.faint; line.size = new Size(0, 1); line.addSpacer();
  w.addSpacer(8);
  dayRows(w, a, 7);
  w.addSpacer();
  return w;
}
// Sperrbildschirm
function accCircular(place, data, a){
  const w = new ListWidget(); w.addAccessoryWidgetBackground = true;
  const h = a.hours[0], c = cond(h.code);
  const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
  const r1 = s.addStack(); r1.addSpacer(); symbol(r1, symbolName(c.k, h.day), 16); r1.addSpacer();
  const r2 = s.addStack(); r2.addSpacer(); text(r2, r0(h.t) + '°', 18, {weight: 'bold'}); r2.addSpacer();
  return w;
}
function accRect(place, data, a){
  const w = new ListWidget();
  const h = a.hours[0], d = a.days[0], c = cond(h.code);
  const r1 = w.addStack(); r1.centerAlignContent(); r1.spacing = 4;
  symbol(r1, symbolName(c.k, h.day), 14);
  text(r1, `${r0(h.t)}° ${place.name}`, 14, {weight: 'bold', scale: .7});
  text(w, `${c.t} · ↑${r0(d.max)}° ↓${r0(d.min)}°`, 12, {scale: .7});
  text(w, rainLine(a.hours), 12, {scale: .7});
  return w;
}
function accInline(place, data, a){
  const w = new ListWidget(); const h = a.hours[0], d = a.days[0];
  text(w, `${r0(h.t)}° ${cond(h.code).t} · ${r0(d.max)}°/${r0(d.min)}°`, 12);
  return w;
}
function errorWidget(msg){
  const w = new ListWidget(); w.backgroundColor = new Color('#2a3446'); w.setPadding(14, 14, 14, 14);
  text(w, 'Wetter', 13, {weight: 'bold'}); w.addSpacer(4);
  text(w, 'Keine Daten: ' + msg, 11, {color: C.mute, lines: 4});
  return w;
}

/* ---------- Start ---------- */
const family = config.widgetFamily || 'medium';
let widget;
try{
  const place = await getPlace();
  const data = await getData(place);
  const a = analyse(data.raw);
  if(!a.hours.length || !a.days.length) throw new Error('unvollständig');
  const make = {small, medium: LAYOUT === 'outlook' ? outlook : medium, large, extraLarge: large, accessoryCircular: accCircular, accessoryRectangular: accRect, accessoryInline: accInline}[family] || medium;
  widget = make(place, data, a);
}catch(e){
  widget = errorWidget(String(e.message || e));
}
widget.url = APP_URL;
widget.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
if(config.runsInWidget) Script.setWidget(widget);
else if(family === 'small') await widget.presentSmall();
else if(family === 'large') await widget.presentLarge();
else await widget.presentMedium();
Script.complete();
