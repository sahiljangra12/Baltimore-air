#!/usr/bin/env python3
"""
Baltimore Air — monitor data builder.

Pulls the public AirNow hourly observation files (EPA / MDE / DC DOEE regulatory
monitors, no API key needed) for every station within RADIUS_KM of Baltimore,
keeps a rolling 7-day window in data/stations_7d.json for the dashboard map and
charts, and appends every new hour to a permanent monthly CSV archive in
data/archive/. Only the Python standard library is used.

Run:  python scripts/fetch_airnow.py
"""
from __future__ import annotations

import csv
import io
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
STATE = os.path.join(DATA, "stations_7d.json")
ARCHIVE = os.path.join(DATA, "archive")

CENTER = (39.2904, -76.6122)          # Baltimore City Hall
RADIUS_KM = 90                        # takes in the Baltimore–Washington corridor
WINDOW_H = 168                        # 7 days
MAX_FETCH = 180                       # safety cap per run
URL = "https://files.airnowtech.org/airnow/{y}/{ymd}/HourlyAQObs_{ymd}{h}.dat"

# AirNow column -> short key
FIELDS = {
    "PM25": "pm25", "PM25_AQI": "pm25_aqi",
    "OZONE": "o3", "OZONE_AQI": "o3_aqi",
    "NO2": "no2", "NO2_AQI": "no2_aqi",
    "PM10": "pm10", "PM10_AQI": "pm10_aqi",
    "CO": "co", "SO2": "so2",
}
KEYS = list(FIELDS.values())


def haversine(a, b):
    r = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def num(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if v < -900:            # AirNow missing-value sentinels
        return None
    return round(v, 2)


def fetch_hour(dt: datetime):
    """Return list of row dicts for one UTC hour, [] if the file has no local rows,
    or None if the file does not exist (yet)."""
    ymd = dt.strftime("%Y%m%d")
    url = URL.format(y=dt.year, ymd=ymd, h=dt.strftime("%H"))
    req = urllib.request.Request(url, headers={"User-Agent": "baltimore-air-dashboard/1.0 (GitHub Actions)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                text = r.read().decode("utf-8", errors="replace")
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(2 * (attempt + 1))
        except Exception:
            time.sleep(2 * (attempt + 1))
    else:
        return None

    rows = []
    for rec in csv.DictReader(io.StringIO(text)):
        try:
            lat, lon = float(rec["Latitude"]), float(rec["Longitude"])
        except (KeyError, ValueError):
            continue
        d = haversine(CENTER, (lat, lon))
        if d > RADIUS_KM:
            continue
        vals = {k: num(rec.get(src)) for src, k in FIELDS.items()}
        if all(v is None for v in vals.values()):
            continue
        rows.append({
            "id": rec.get("AQSID", "").strip(),
            "name": rec.get("SiteName", "").strip(),
            "lat": lat, "lon": lon,
            "agency": rec.get("DataSource", "").strip(),
            "state": rec.get("StateName", "").strip(),
            "dist_km": round(d, 1),
            **vals,
        })
    return rows


def load_state():
    if not os.path.exists(STATE):
        return {}, {}, set()
    with open(STATE) as f:
        s = json.load(f)
    hours = s.get("hours", [])
    meta, obs = {}, {}
    for st in s.get("stations", []):
        meta[st["id"]] = {k: st[k] for k in ("id", "name", "lat", "lon", "agency", "state", "dist_km")}
        for i, h in enumerate(hours):
            rec = {k: st["series"].get(k, [None] * len(hours))[i] for k in KEYS}
            if any(v is not None for v in rec.values()):
                obs[(h, st["id"])] = rec
    return meta, obs, set(s.get("complete_hours", []))


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:00Z")


def main():
    os.makedirs(ARCHIVE, exist_ok=True)
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    hours = [now - timedelta(hours=i) for i in range(WINDOW_H, 0, -1)]  # oldest .. now-1h
    hour_keys = [iso(h) for h in hours]

    meta, obs, complete = load_state()
    complete &= set(hour_keys)

    todo = [h for h in hours if iso(h) not in complete][-MAX_FETCH:]
    print(f"{len(todo)} hour file(s) to fetch")
    new_rows = []
    for h in todo:
        rows = fetch_hour(h)
        k = iso(h)
        if rows is None:
            # file not published yet — retry next run if it's recent, else give up
            if now - h > timedelta(hours=12):
                complete.add(k)
            print(f"  {k}: not available")
            continue
        complete.add(k)
        for r in rows:
            meta[r["id"]] = {x: r[x] for x in ("id", "name", "lat", "lon", "agency", "state", "dist_km")}
            obs[(k, r["id"])] = {x: r[x] for x in KEYS}
            new_rows.append((k, r))
        print(f"  {k}: {len(rows)} station(s)")

    # ---- rolling 7-day JSON for the dashboard
    stations = []
    for sid, m in meta.items():
        series = {key: [] for key in KEYS}
        has = False
        for k in hour_keys:
            rec = obs.get((k, sid))
            for key in KEYS:
                v = rec.get(key) if rec else None
                series[key].append(v)
                has = has or v is not None
        if not has:
            continue
        series = {key: v for key, v in series.items() if any(x is not None for x in v)}
        stations.append({**m, "series": series})
    stations.sort(key=lambda s: s["dist_km"])

    out = {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "U.S. EPA AirNow hourly observations (files.airnowtech.org); preliminary, not QA'd",
        "center": CENTER, "radius_km": RADIUS_KM,
        "hours": hour_keys,
        "complete_hours": sorted(complete),
        "stations": stations,
    }
    with open(STATE, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {STATE}: {len(stations)} stations x {len(hour_keys)} hours")

    # ---- permanent archive (one CSV per month)
    by_month = {}
    for k, r in new_rows:
        by_month.setdefault(k[:7], []).append((k, r))
    cols = ["time_utc", "aqsid", "site", "lat", "lon", "agency"] + KEYS
    for month, rows in by_month.items():
        path = os.path.join(ARCHIVE, f"{month}.csv")
        seen = set()
        if os.path.exists(path):
            with open(path) as f:
                seen = {(row["time_utc"], row["aqsid"]) for row in csv.DictReader(f)}
        new = not os.path.exists(path)
        with open(path, "a", newline="") as f:
            w = csv.writer(f)
            if new:
                w.writerow(cols)
            for k, r in sorted(rows, key=lambda x: (x[0], x[1]["id"])):
                if (k, r["id"]) in seen:
                    continue
                w.writerow([k, r["id"], r["name"], r["lat"], r["lon"], r["agency"]] +
                           ["" if r[x] is None else r[x] for x in KEYS])
        print(f"archive {path}: +{len(rows)} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
