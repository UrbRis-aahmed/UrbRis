"""Hikes: GoPro clips from a Drive folder, turned into one track per hike.

The Drive side is hikes_setup/drive_watch.gs. It sends each clip's GPS points and a few
raw video keyframes. This module decodes the keyframes to JPEG, groups clips into hikes,
works out the stats, and serves them to /hikes. Every data call needs HIKE_SYNC_KEY.
"""
import base64, hmac, math, os, re, shutil, subprocess, uuid
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

SAME_HIKE_GAP_SEC = 3 * 3600   # clips further apart than this are separate hikes
MAX_WALK_MPS = 8               # faster than this between two fixes is a GPS jump
CLIMB_STEP_M = 5               # smaller rises are treated as GPS altitude noise
FILE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,100}$")
UNPLACED_ID = "unplaced"       # row holding clips that had no usable GPS

def key_ok(given):
    want = os.environ.get("HIKE_SYNC_KEY", "")
    return bool(want) and hmac.compare_digest(want.encode(), (given or "").encode())

# ---- Keyframe -> JPEG ----

def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None

def annexb(codec, config, sample):
    """MP4 stores parameter sets apart and prefixes NAL units with a length. A bare
    decoder wants them inline, each after a 00 00 00 01 start code."""
    sc = b"\x00\x00\x00\x01"
    nals = []
    if codec == "hevc":
        n_len = (config[21] & 3) + 1
        o = 23
        for _ in range(config[22]):
            count = int.from_bytes(config[o + 1:o + 3], "big")
            o += 3
            for _ in range(count):
                n = int.from_bytes(config[o:o + 2], "big")
                nals.append(config[o + 2:o + 2 + n])
                o += 2 + n
    else:
        n_len = (config[4] & 3) + 1
        o = 5
        for mask in (0x1F, 0xFF):
            count = config[o] & mask
            o += 1
            for _ in range(count):
                n = int.from_bytes(config[o:o + 2], "big")
                nals.append(config[o + 2:o + 2 + n])
                o += 2 + n
    o = 0
    while o + n_len <= len(sample):
        n = int.from_bytes(sample[o:o + n_len], "big")
        nals.append(sample[o + n_len:o + n_len + n])
        o += n_len + n
    return b"".join(sc + n for n in nals)

def decode_frame(ffmpeg, codec, config, sample):
    r = subprocess.run(
        [ffmpeg, "-loglevel", "error", "-threads", "1", "-f", codec, "-i", "pipe:0",
         "-frames:v", "1", "-vf", "scale=800:-2", "-pix_fmt", "yuvj420p", "-q:v", "5",
         "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"],
        input=annexb(codec, config, sample), capture_output=True, timeout=25)
    return r.stdout if r.stdout[:2] == b"\xff\xd8" else None

def handle_frames(data, upload):
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        return {"urls": [], "photosOff": True}
    codec = data.get("codec")
    if codec not in ("hevc", "h264"):
        raise ValueError("unknown codec")
    config = base64.b64decode(data["config"])
    urls = []
    for f in data["frames"][:8]:
        url = None
        try:
            jpg = decode_frame(ffmpeg, codec, config, base64.b64decode(f))
            if jpg:
                url = upload("route-images", "hikes/" + uuid.uuid4().hex + ".jpg", jpg, "image/jpeg")
        except Exception as e:
            print("  [hikes] frame failed:", e)
        urls.append(url)
    return {"urls": urls}

# ---- Clips -> hikes ----

def metres(a, b):
    r = math.pi / 180
    x = (b[1] - a[1]) * r * math.cos((a[0] + b[0]) / 2 * r)
    y = (b[0] - a[0]) * r
    return math.hypot(x, y) * 6371000

def clean_points(raw):
    pts = []
    for p in raw:
        lat, lon, ele, t = (float(v) for v in p)
        if not all(map(math.isfinite, (lat, lon, ele, t))) or abs(lat) > 90 or abs(lon) > 180:
            continue
        p = [round(lat, 6), round(lon, 6), round(ele, 1), int(t)]
        if pts:
            dt = p[3] - pts[-1][3]
            if dt <= 0 or metres(pts[-1], p) > MAX_WALK_MPS * dt + 15:
                continue
        pts.append(p)
    return pts

def climb(points):
    up = down = 0.0
    if not points:
        return 0, 0
    e = [p[2] for p in points]
    smooth = [sum(e[max(0, i - 2):i + 3]) / len(e[max(0, i - 2):i + 3]) for i in range(len(e))]
    ref = smooth[0]
    for v in smooth:
        if abs(v - ref) >= CLIMB_STEP_M:
            if v > ref: up += v - ref
            else: down += ref - v
            ref = v
    return round(up), round(down)

def local_name(t):
    try:
        d = datetime.fromtimestamp(t, ZoneInfo("America/Toronto"))
    except Exception:
        d = datetime.fromtimestamp(t, timezone.utc)
    return "Hike, " + d.strftime("%a %b ") + str(d.day) + d.strftime(", %Y")

def summarize(clips):
    recorded = sum(metres(a, b) for c in clips for a, b in zip(c["points"], c["points"][1:]))
    gaps = sum(metres(a["points"][-1], b["points"][0]) for a, b in zip(clips, clips[1:]))
    ups = [climb(c["points"]) for c in clips]
    first, last = clips[0]["points"][0], clips[-1]["points"][-1]
    return {
        "recordedKm": round(recorded / 1000, 2),
        "gapKm": round(gaps / 1000, 2),       # straight line between clips, so a minimum
        "upM": sum(u for u, _ in ups), "downM": sum(d for _, d in ups),
        "elapsedMin": round((last[3] - first[3]) / 60),
        "clips": len(clips), "photos": sum(len(c["photos"]) for c in clips),
    }

def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()

def handle_clip(data, db):
    fid = str(data.get("fileId", ""))
    if not FILE_ID_RE.match(fid):
        raise ValueError("bad file id")
    # Only stills this server stored itself, never an arbitrary link.
    storage = os.environ.get("SUPABASE_URL", "").rstrip("/") + "/storage/v1/object/public/route-images/hikes/"
    clip = {
        "fileId": fid, "name": str(data.get("name", ""))[:200],
        "durationSec": int(data.get("durationSec") or 0),
        "points": clean_points(data.get("points", [])[:2000]),
        "photos": [p for p in data.get("photos", [])[:60] if str(p.get("url", "")).startswith(storage)],
    }
    merge = {"Prefer": "resolution=merge-duplicates"}
    if len(clip["points"]) < 2:
        rows = db("GET", "hikes?id=eq." + UNPLACED_ID + "&select=data")
        clips = [c for c in (rows[0]["data"].get("clips", []) if rows else []) if c["fileId"] != fid]
        clips.append({"fileId": fid, "name": clip["name"], "durationSec": clip["durationSec"]})
        db("POST", "hikes", body={"id": UNPLACED_ID, "name": "Clips without GPS", "started_at": None,
                                  "ended_at": None, "updated_at": datetime.now(timezone.utc).isoformat(),
                                  "meta": {}, "data": {"clips": clips[-100:]}}, extra_headers=merge)
        return {"ok": True, "hike": None}

    start, end = clip["points"][0][3], clip["points"][-1][3]
    def q(t):
        return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = db("GET", "hikes?select=*&started_at=lte." + q(end + SAME_HIKE_GAP_SEC)
              + "&ended_at=gte." + q(start - SAME_HIKE_GAP_SEC) + "&order=started_at&limit=1")
    old = rows[0] if rows else None
    clips = [c for c in (old["data"]["clips"] if old else []) if c["fileId"] != fid] + [clip]
    clips.sort(key=lambda c: c["points"][0][3])
    first, last = clips[0]["points"][0][3], max(c["points"][-1][3] for c in clips)
    row = {
        "id": old["id"] if old else uuid.uuid4().hex[:12],
        "name": old["name"] if old else local_name(first),
        "started_at": iso(first), "ended_at": iso(last),
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "meta": summarize(clips), "data": {"clips": clips},
    }
    db("POST", "hikes", body=row, extra_headers=merge)
    print("  [hikes] %s: %d clips, %.2f km recorded" % (row["name"], len(clips), row["meta"]["recordedKm"]))
    return {"ok": True, "hike": row["id"]}

def list_hikes(db):
    rows = db("GET", "hikes?select=id,name,started_at,meta&started_at=not.is.null&order=started_at.desc&limit=500") or []
    un = db("GET", "hikes?id=eq." + UNPLACED_ID + "&select=data")
    return {"hikes": rows, "unplaced": un[0]["data"].get("clips", []) if un else []}

def get_hike(hid, db):
    if not re.match(r"^[a-f0-9]{12}$", hid or ""):
        return None
    rows = db("GET", "hikes?id=eq." + hid + "&select=*")
    return rows[0] if rows else None
