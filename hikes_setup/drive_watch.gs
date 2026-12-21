/**
 * Urbris hike sync - runs inside your own Google account (script.google.com).
 *
 * Every 10 minutes it looks in the Drive folder "Urbris Hikes" for new GoPro clips.
 * For each one it reads only the GPS track and a few still frames (a few MB, not the
 * whole video) and sends those to Urbris. The videos stay in your Drive.
 *
 * Setup: run setup() once, then copy the key it prints into Render.
 */
const URBRIS_URL = 'https://urbris.com';
const FOLDER_NAME = 'Urbris Hikes';
const EVERY_MINUTES = 10;
const GPS_EVERY_SEC = 5;        // one track point every 5 s is ~7 m at walking pace
const MAX_GPS_READS = 400;      // per clip
const PHOTO_EVERY_M = 100;
const MAX_PHOTOS = 30;          // per clip
const START_CLIP_BEFORE_MS = 150 * 1000;  // Google stops a run at 6 minutes
const STOP_PHOTOS_AFTER_MS = 270 * 1000;
const MAX_TRIES = 6;

function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('KEY', key);
  }
  hikeFolder_();
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'checkForHikes')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkForHikes').timeBased().everyMinutes(EVERY_MINUTES).create();
  console.log('Drive folder ready: ' + FOLDER_NAME);
  console.log('In Render, set HIKE_SYNC_KEY to:\n' + key);
  console.log('Then open this on your phone and bookmark it:\n' + URBRIS_URL + '/hikes#key=' + key);
}

function hikeFolder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function checkForHikes() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;  // the previous run is still going
  try {
    const started = Date.now();
    const props = PropertiesService.getScriptProperties();
    const state = JSON.parse(props.getProperty('STATE') || '{}');  // file id -> 'ok' or tries so far
    const files = [];
    const it = hikeFolder_().getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (/\.mp4$/i.test(f.getName())) files.push({ id: f.getId(), name: f.getName(), size: f.getSize() });
    }
    // Forget clips that have left the folder, so the saved list stays small.
    const present = {};
    files.forEach(f => { if (state[f.id]) present[f.id] = state[f.id]; });
    const todo = files
      .filter(f => present[f.id] !== 'ok' && !(present[f.id] >= MAX_TRIES))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const f of todo) {
      if (Date.now() - started > START_CLIP_BEFORE_MS) break;  // the rest go next run
      try {
        sendClip_(f, started);
        present[f.id] = 'ok';
        console.log('Sent ' + f.name);
      } catch (e) {
        present[f.id] = (present[f.id] || 0) + 1;
        console.error(f.name + ' failed (try ' + present[f.id] + '): ' + e.message);
      }
      props.setProperty('STATE', JSON.stringify(present));
    }
    props.setProperty('STATE', JSON.stringify(present));
  } finally {
    lock.releaseLock();
  }
}

/** Run this by hand to try failed clips again. */
function retryFailed() {
  const props = PropertiesService.getScriptProperties();
  const state = JSON.parse(props.getProperty('STATE') || '{}');
  Object.keys(state).forEach(id => { if (state[id] !== 'ok') delete state[id]; });
  props.setProperty('STATE', JSON.stringify(state));
  checkForHikes();
}

function sendClip_(file, started) {
  const clip = readClip_(file);
  const points = clip.gps ? readTrack_(file, clip.gps) : [];
  const photos = points.length && clip.video ? sendPhotos_(file, clip.video, points, started) : [];
  post_('/hikes/clip', {
    fileId: file.id, name: file.name, durationSec: Math.round(clip.durationSec),
    points: points.map(p => [p.lat, p.lon, p.ele, p.t]), photos: photos
  });
}

// ---- Talking to Drive and Urbris ----

function rangeRequest_(id, start, length) {
  return {
    url: 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media&supportsAllDrives=true',
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      Range: 'bytes=' + start + '-' + (start + length - 1)
    },
    muteHttpExceptions: true
  };
}

function readRanges_(id, ranges) {
  const out = [];
  for (let i = 0; i < ranges.length; i += 20) {
    const batch = ranges.slice(i, i + 20);
    UrlFetchApp.fetchAll(batch.map(r => rangeRequest_(id, r[0], r[1]))).forEach(resp => {
      const code = resp.getResponseCode();
      if (code !== 206) throw new Error('Drive read failed (' + code + '): ' + resp.getContentText().slice(0, 200));
      out.push(Uint8Array.from(resp.getContent()));  // signed bytes in, unsigned out
    });
  }
  return out;
}

function post_(path, body) {
  const resp = UrlFetchApp.fetch(URBRIS_URL + path, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { 'X-Hike-Key': PropertiesService.getScriptProperties().getProperty('KEY') }
  });
  if (resp.getResponseCode() !== 200) {
    throw new Error('Urbris said ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 200));
  }
  return JSON.parse(resp.getContentText());
}

// ---- MP4: find the GPS and video samples without downloading the video ----

function u32_(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function i32_(b, o) { return (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]; }
function u16_(b, o) { return (b[o] << 8) | b[o + 1]; }
function u64_(b, o) { return u32_(b, o) * 4294967296 + u32_(b, o + 4); }
function str_(b, o, n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; }

function boxes_(b, start, end) {
  const out = [];
  let o = start;
  while (o + 8 <= end) {
    let size = u32_(b, o), head = 8;
    if (size === 1) { size = u64_(b, o + 8); head = 16; }
    if (size === 0) size = end - o;
    if (size < head || o + size > end) break;
    out.push({ type: str_(b, o + 4, 4), start: o + head, end: o + size });
    o += size;
  }
  return out;
}

function box_(b, parent, path) {
  let cur = parent;
  for (const type of path.split('/')) {
    cur = boxes_(b, cur.start, cur.end).find(x => x.type === type);
    if (!cur) return null;
  }
  return cur;
}

function readClip_(file) {
  let pos = 0, moov = null;
  while (pos + 16 <= file.size) {
    const h = readRanges_(file.id, [[pos, 16]])[0];
    let size = u32_(h, 0), head = 8;
    if (size === 1) { size = u64_(h, 8); head = 16; }
    if (size === 0) size = file.size - pos;
    if (size < head) break;
    if (str_(h, 4, 4) === 'moov') { moov = [pos, size]; break; }
    pos += size;
  }
  if (!moov) throw new Error('not a complete MP4 (no index found)');
  if (moov[1] > 45e6) throw new Error('video index too large');
  const b = readRanges_(file.id, [moov])[0];
  const root = boxes_(b, 0, b.length)[0];
  const clip = { gps: null, video: null, durationSec: 0 };
  boxes_(b, root.start, root.end).filter(x => x.type === 'trak').forEach(trak => {
    const stbl = box_(b, trak, 'mdia/minf/stbl');
    const mdhd = box_(b, trak, 'mdia/mdhd');
    const stsd = stbl && box_(b, stbl, 'stsd');
    if (!stsd || !mdhd) return;
    const codec = str_(b, stsd.start + 12, 4);
    if (codec === 'gpmd') clip.gps = sampleTable_(b, stbl, mdhd);
    if (!clip.video && ['hvc1', 'hev1', 'avc1'].indexOf(codec) >= 0) {
      const t = sampleTable_(b, stbl, mdhd);
      const entry = { start: stsd.start + 16 + 78, end: stsd.start + 8 + u32_(b, stsd.start + 8) };
      const conf = box_(b, entry, codec === 'avc1' ? 'avcC' : 'hvcC');
      if (!conf) return;
      t.codec = codec === 'avc1' ? 'h264' : 'hevc';
      t.config = Array.from(b.subarray(conf.start, conf.end));
      clip.video = t;
      clip.durationSec = t.durationSec;
    }
  });
  return clip;
}

function sampleTable_(b, stbl, mdhd) {
  const v1 = b[mdhd.start] === 1;
  const scale = u32_(b, mdhd.start + (v1 ? 20 : 12));
  const stsz = box_(b, stbl, 'stsz').start, stsc = box_(b, stbl, 'stsc').start, stts = box_(b, stbl, 'stts').start;
  const co64 = box_(b, stbl, 'co64'), co = co64 || box_(b, stbl, 'stco');
  const fixed = u32_(b, stsz + 4), n = u32_(b, stsz + 8);
  const size = new Array(n), offset = new Array(n), time = new Array(n);
  for (let i = 0; i < n; i++) size[i] = fixed || u32_(b, stsz + 12 + i * 4);

  const chunks = u32_(b, co.start + 4), runs = u32_(b, stsc + 4);
  let s = 0, run = 0;
  for (let c = 0; c < chunks && s < n; c++) {
    while (run + 1 < runs && u32_(b, stsc + 8 + (run + 1) * 12) <= c + 1) run++;
    let o = co64 ? u64_(b, co.start + 8 + c * 8) : u32_(b, co.start + 8 + c * 4);
    const per = u32_(b, stsc + 8 + run * 12 + 4);
    for (let k = 0; k < per && s < n; k++) { offset[s] = o; o += size[s]; s++; }
  }
  let t = 0, i = 0;
  for (let r = 0; r < u32_(b, stts + 4); r++) {
    const count = u32_(b, stts + 8 + r * 8), delta = u32_(b, stts + 12 + r * 8);
    for (let k = 0; k < count && i < n; k++) { time[i++] = t / scale; t += delta; }
  }
  const stss = box_(b, stbl, 'stss');
  let keys = null;
  if (stss) {
    keys = [];
    for (let k = 0; k < u32_(b, stss.start + 4); k++) keys.push(u32_(b, stss.start + 8 + k * 4) - 1);
  }
  return { size: size, offset: offset, time: time, keys: keys, durationSec: t / scale };
}

// ---- GPS (GoPro's GPMF format; GPS9 on Hero 11 and 13, GPS5 on older cameras) ----

function klv_(b, start, end) {
  const out = [];
  let o = start;
  while (o + 8 <= end) {
    const key = str_(b, o, 4), type = b[o + 4], struct = b[o + 5], repeat = u16_(b, o + 6);
    const len = struct * repeat;
    if (key === '\0\0\0\0' || o + 8 + len > end) break;
    out.push({ key: key, type: type, struct: struct, repeat: repeat, start: o + 8, end: o + 8 + len });
    o += 8 + ((len + 3) & ~3);
  }
  return out;
}

/** First trustworthy fix in one ~1 second block of telemetry, or null. */
function firstFix_(b) {
  for (const dev of klv_(b, 0, b.length).filter(k => k.key === 'DEVC')) {
    for (const strm of klv_(b, dev.start, dev.end).filter(k => k.key === 'STRM')) {
      const items = {};
      klv_(b, strm.start, strm.end).forEach(k => { items[k.key] = k; });
      const gps = items.GPS9 || items.GPS5, scal = items.SCAL;
      if (!gps || !scal) continue;
      const sc = [];
      for (let i = 0; i < scal.repeat; i++) {
        sc.push(scal.struct === 2 ? u16_(b, scal.start + i * 2) : i32_(b, scal.start + i * 4));
      }
      for (let i = 0; i < gps.repeat; i++) {
        const o = gps.start + i * gps.struct;
        const v = k => i32_(b, o + k * 4) / sc[k];
        let fix, dop, t;
        if (items.GPS9) {
          dop = u16_(b, o + 28) / sc[7];
          fix = u16_(b, o + 30) / sc[8];
          t = Date.UTC(2000, 0, 1) / 1000 + v(5) * 86400 + v(6);  // days since 2000 + seconds
        } else {
          fix = items.GPSF ? u32_(b, items.GPSF.start) : 0;
          dop = items.GPSP ? u16_(b, items.GPSP.start) / 100 : 99;
          const u = items.GPSU ? str_(b, items.GPSU.start, 16) : '';  // yymmddhhmmss.sss
          const d = k => Number(u.substr(k, 2));
          t = u ? Date.UTC(2000 + d(0), d(2) - 1, d(4), d(6), d(8), Number(u.substr(10, 2))) / 1000 : NaN;
        }
        if (fix < 2 || dop > 10 || !isFinite(t)) continue;
        if (Math.abs(v(0)) > 90 || Math.abs(v(1)) > 180 || (!v(0) && !v(1))) continue;
        return { lat: +v(0).toFixed(6), lon: +v(1).toFixed(6), ele: +v(2).toFixed(1), t: Math.round(t) };
      }
    }
  }
  return null;
}

function readTrack_(file, gps) {
  const pick = [];
  const step = Math.max(GPS_EVERY_SEC, gps.durationSec / MAX_GPS_READS);
  let next = 0;
  for (let i = 0; i < gps.time.length; i++) {
    if (gps.time[i] + 1e-6 >= next || i === gps.time.length - 1) { pick.push(i); next = gps.time[i] + step; }
  }
  const points = [];
  readRanges_(file.id, pick.map(i => [gps.offset[i], gps.size[i]])).forEach((b, k) => {
    const p = firstFix_(b);
    if (!p) return;
    p.clipSec = gps.time[pick[k]];
    points.push(p);
  });
  return points;
}

// ---- Still frames ----

function metres_(a, b) {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}

function photoSpots_(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += metres_(points[i - 1], points[i]);
  const spacing = Math.max(PHOTO_EVERY_M, total / (MAX_PHOTOS - 1));
  const spots = [points[0]];
  let since = 0;
  for (let i = 1; i < points.length && spots.length < MAX_PHOTOS; i++) {
    since += metres_(points[i - 1], points[i]);
    if (since >= spacing) { spots.push(points[i]); since = 0; }
  }
  return spots;
}

function sendPhotos_(file, video, points, started) {
  const photos = [];
  const keyAt = sec => {
    if (!video.keys) return 0;
    let best = video.keys[0];
    for (const k of video.keys) { if (video.time[k] <= sec + 0.05) best = k; else break; }
    return best;
  };
  const spots = photoSpots_(points);
  for (let i = 0; i < spots.length; i += 4) {
    if (Date.now() - started > STOP_PHOTOS_AFTER_MS) break;
    const batch = spots.slice(i, i + 4);
    const frames = readRanges_(file.id, batch.map(p => { const k = keyAt(p.clipSec); return [video.offset[k], video.size[k]]; }));
    const r = post_('/hikes/frames', {
      codec: video.codec, config: Utilities.base64Encode(video.config.map(signed_)),
      frames: frames.map(f => Utilities.base64Encode(Array.from(f, signed_)))
    });
    if (r.photosOff) break;
    r.urls.forEach((url, k) => {
      const p = batch[k];
      if (url) photos.push({ lat: p.lat, lon: p.lon, t: p.t, clipSec: Math.round(p.clipSec), url: url });
    });
  }
  return photos;
}

function signed_(x) { return x > 127 ? x - 256 : x; }  // Google's base64 wants signed bytes
