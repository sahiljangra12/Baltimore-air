"""Regional context: wildfire detections, satellite smoke analysis and where Baltimore's air came from.

- NASA FIRMS VIIRS (NOAA-20) active fires, last 24 h, eastern US.
- NOAA Hazard Mapping System (HMS) smoke polygons for today (or yesterday), with density.
- 48-hour backward trajectories ending at Baltimore, at 10 m and at 850 hPa (about 1.5 km),
  integrated through Open-Meteo hourly winds on a 1.5 degree grid.
"""
import csv, io, math, re, time, xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from common import http, open_meteo, hav_km, dump

LAT0, LON0 = 39.2904, -76.6122
BOX = (30.0, 50.0, -96.0, -62.0)  # lat min, lat max, lon min, lon max
H = 3600

def fires():
    url = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_USA_contiguous_and_Hawaii_24h.csv"
    rows = []
    for r in csv.DictReader(io.StringIO(http(url).decode())):
        la, lo = float(r["latitude"]), float(r["longitude"])
        if BOX[0] <= la <= BOX[1] and BOX[2] <= lo <= BOX[3] and r["confidence"] != "low":
            rows.append([round(la, 3), round(lo, 3), round(float(r["frp"] or 0), 1), r["acq_date"] + "T" + r["acq_time"][:2] + ":" + r["acq_time"][2:] + "Z"])
    rows.sort(key=lambda x: -x[2])
    return rows[:2500]

def pip(x, y, poly):
    inside = False; n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1: inside = not inside
    return inside

def smoke():
    now = datetime.now(timezone.utc)
    for d in (now, now - timedelta(days=1)):
        url = f"https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Smoke_Polygons/KML/{d:%Y}/{d:%m}/hms_smoke{d:%Y%m%d}.kml"
        try: raw = http(url, tries=2)
        except Exception as e: print("smoke", e); continue
        root = ET.fromstring(raw)
        ns = {"k": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {"k": ""}
        polys = []
        for f in root.iter():
            if not f.tag.endswith("Folder"): continue
            name = "".join((c.text or "") for c in f if c.tag.endswith("name")).strip()
            dens = "Heavy" if "Heavy" in name else "Medium" if "Medium" in name else "Light" if "Light" in name else None
            if not dens: continue
            for co in f.iter():
                if not co.tag.endswith("coordinates") or not co.text: continue
                pts = [tuple(map(float, p.split(",")[:2])) for p in co.text.split()]
                if len(pts) < 3: continue
                xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
                if max(ys) < BOX[0] or min(ys) > BOX[1] or max(xs) < BOX[2] or min(xs) > BOX[3]: continue
                step = max(1, len(pts) // 120)
                polys.append({"d": dens, "c": [[round(x, 2), round(y, 2)] for x, y in pts[::step]]})
        over = None
        for p in polys:
            if pip(LON0, LAT0, [tuple(c) for c in p["c"]]):
                rank = {"Light": 1, "Medium": 2, "Heavy": 3}
                if over is None or rank[p["d"]] > rank[over]: over = p["d"]
        return {"date": f"{d:%Y-%m-%d}", "polygons": polys, "overhead": over}
    return {"date": None, "polygons": [], "overhead": None}

def trajectories():
    lats = [33 + 1.5 * i for i in range(10)]          # 33 .. 46.5
    lons = [-90 + 2.0 * j for j in range(13)]          # -90 .. -66
    pts = [(a, b) for a in lats for b in lons]
    res = open_meteo("/v1/forecast", dict(
        latitude=",".join(f"{a:.2f}" for a, b in pts), longitude=",".join(f"{b:.2f}" for a, b in pts),
        hourly="wind_speed_10m,wind_direction_10m,wind_speed_850hPa,wind_direction_850hPa",
        past_days=3, forecast_days=1, wind_speed_unit="ms", timeformat="unixtime"),
        ["https://api.open-meteo.com", "https://historical-forecast-api.open-meteo.com"])
    times = res[0]["hourly"]["time"]; tix = {t: i for i, t in enumerate(times)}
    def uv(level, i, k):
        h = res[k]["hourly"]; s = h[f"wind_speed_{level}"][i]; d = h[f"wind_direction_{level}"][i]
        if s is None or d is None: return 0.0, 0.0
        r = math.radians(d); return -s * math.sin(r), -s * math.cos(r)   # direction wind blows FROM
    def wind(level, la, lo, t):
        i = tix.get(t // H * H)
        if i is None: return 0.0, 0.0
        fi = (la - lats[0]) / 1.5; fj = (lo - lons[0]) / 2.0
        i0 = min(max(int(math.floor(fi)), 0), len(lats) - 2); j0 = min(max(int(math.floor(fj)), 0), len(lons) - 2)
        a = min(max(fi - i0, 0), 1); b = min(max(fj - j0, 0), 1)
        u = v = 0.0
        for di, dj, w in ((0, 0, (1 - a) * (1 - b)), (1, 0, a * (1 - b)), (0, 1, (1 - a) * b), (1, 1, a * b)):
            uu, vv = uv(level, i, (i0 + di) * len(lons) + (j0 + dj)); u += w * uu; v += w * vv
        return u, v
    now = int(time.time()) // H * H
    t_end = max(t for t in times if t <= now)
    out = {}
    for level in ("10m", "850hPa"):
        la, lo, t = LAT0, LON0, t_end; path = [[round(lo, 3), round(la, 3), 0]]
        for step in range(1, 49):
            for _ in range(4):                                   # 15-minute sub-steps, backwards in time
                u, v = wind(level, la, lo, t)
                la -= v * 900 / 111000; lo -= u * 900 / (111000 * math.cos(math.radians(la))); t -= 900
            if not (lats[0] - 1 <= la <= lats[-1] + 1 and lons[0] - 1 <= lo <= lons[-1] + 1): break
            path.append([round(lo, 3), round(la, 3), step])
        out[level] = path
    return t_end * 1000, out

def main():
    ctx = {"updated": int(time.time())}
    try: ctx["fires"] = fires()
    except Exception as e: print("fires failed", e); ctx["fires"] = None
    try: ctx["smoke"] = smoke()
    except Exception as e: print("smoke failed", e); ctx["smoke"] = None
    try:
        ctx["traj_end"], ctx["traj"] = trajectories()
        # fires the air passed near (within 75 km of either path)
        near = 0
        for f in ctx["fires"] or []:
            if any(hav_km(f[0], f[1], p[1], p[0]) < 75 for lvl in ctx["traj"].values() for p in lvl[::2]): near += 1
        ctx["fires_near_path"] = near
        for lvl, p in ctx["traj"].items():
            far = p[-1]; ctx.setdefault("origin", {})[lvl] = {"km": round(hav_km(39.2904, -76.6122, far[1], far[0])), "h": far[2], "lat": far[1], "lon": far[0]}
    except Exception as e: print("trajectory failed", e); ctx["traj"] = None
    dump("data/context.json", ctx)
    print({k: (len(v) if isinstance(v, list) else v) for k, v in ctx.items() if k not in ("traj", "smoke")},
          "smoke polys", len((ctx.get("smoke") or {}).get("polygons", [])), "overhead", (ctx.get("smoke") or {}).get("overhead"), ctx.get("origin"))

if __name__ == "__main__":
    main()
