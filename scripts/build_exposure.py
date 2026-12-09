"""Neighbourhood exposure and an air-health vulnerability index for Baltimore City tracts.

Exposure: inverse-distance weighted (power 2, monitors within 40 km) 7-day mean PM2.5 and NO2 at each
tract's centroid, plus the latest hour of PM2.5. Air-health vulnerability index: the mean of three
percentile ranks across tracts (share of the tract within 200 m of a major road, adult asthma
prevalence, poverty rate), scaled 0-100, in the spirit of EPA EJScreen. The monitor-based PM2.5 and
NO2 surfaces are left out of the index because they barely vary between tracts. With only a handful of regulatory monitors the exposure gradient is smooth;
a dense sensor network (e.g. SEARCH or PurpleAir) would sharpen it street by street.
"""
import json, math, os, time
from common import hav_km, dump

def centroid(geom):
    rings = [geom["coordinates"][0]] if geom["type"] == "Polygon" else [p[0] for p in geom["coordinates"]]
    pts = [c for r in rings for c in r]
    return sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts)

def idw(la, lo, sites):
    num = den = 0.0
    for sla, slo, v in sites:
        d = max(hav_km(la, lo, sla, slo), 1.0)
        if d > 40: continue
        w = 1 / d ** 2; num += w * v; den += w
    return num / den if den else None

def prank(vals):
    ok = sorted(v for v in vals if v is not None); n = len(ok)
    return [None if v is None else 100 * sum(1 for x in ok if x <= v) / n for v in vals]

def main():
    if not os.path.exists("data/tracts.geojson"): print("no tracts yet"); return
    tr = json.load(open("data/tracts.geojson")); st = json.load(open("data/stations_7d.json"))
    def sites(key, last=False):
        out = []
        for s in st["stations"]:
            ser = s["series"].get(key)
            if not ser: continue
            vals = [v for v in (ser[-3:] if last else ser) if v is not None]
            if len(vals) >= (1 if last else 48): out.append((s["lat"], s["lon"], (vals[-1] if last else sum(vals) / len(vals))))
        return out
    pm, no2, pmnow = sites("pm25"), sites("no2"), sites("pm25", last=True)
    rows = []
    for f in tr["features"]:
        la, lo = centroid(f["geometry"]); p = f["properties"]
        rows.append([p["geoid"], idw(la, lo, pm), idw(la, lo, no2), idw(la, lo, pmnow), p.get("asthma"), p.get("poverty"), p["pop"], p.get("income"), p.get("near_road")])
    r_rd, r_as, r_pov = prank([r[8] for r in rows]), prank([r[4] for r in rows]), prank([r[5] for r in rows])
    tracts = {}
    for i, r in enumerate(rows):
        parts = [x for x in (r_rd[i], r_as[i], r_pov[i]) if x is not None]
        vi = round(sum(parts) / len(parts)) if len(parts) == 3 else None
        tracts[r[0]] = [None if r[1] is None else round(r[1], 2), None if r[2] is None else round(r[2], 1), None if r[3] is None else round(r[3], 1), vi]
    # population-weighted summaries and a simple disparity measure
    def pw(idx, sel=lambda r: True):
        num = den = 0
        for r in rows:
            if sel(r) and r[idx] is not None: num += r[idx] * r[6]; den += r[6]
        return round(num / den, 2) if den else None
    pov = sorted(r[5] for r in rows if r[5] is not None)
    q_hi = pov[int(0.8 * (len(pov) - 1))] if pov else None; q_lo = pov[int(0.2 * (len(pov) - 1))] if pov else None
    summary = {"pop": sum(r[6] for r in rows), "tracts": len(rows), "pw_pm25": pw(1), "pw_no2": pw(2),
               "pm25_high_poverty": pw(1, lambda r: r[5] is not None and r[5] >= q_hi), "pm25_low_poverty": pw(1, lambda r: r[5] is not None and r[5] <= q_lo),
               "no2_high_poverty": pw(2, lambda r: r[5] is not None and r[5] >= q_hi), "no2_low_poverty": pw(2, lambda r: r[5] is not None and r[5] <= q_lo),
               "n_pm_sites": len(pm), "n_no2_sites": len(no2),
               "pm25_range": [round(min(r[1] for r in rows if r[1] is not None), 2), round(max(r[1] for r in rows if r[1] is not None), 2)],
               "near_road_high_poverty": pw(8, lambda r: r[5] is not None and r[5] >= q_hi), "near_road_low_poverty": pw(8, lambda r: r[5] is not None and r[5] <= q_lo),
               "asthma_high_poverty": pw(4, lambda r: r[5] is not None and r[5] >= q_hi), "asthma_low_poverty": pw(4, lambda r: r[5] is not None and r[5] <= q_lo),
               "pop_near_road": round(sum(r[6] * r[8] / 100 for r in rows if r[8] is not None))}
    dump("data/exposure.json", {"updated": int(time.time()), "fields": ["pm25_7d", "no2_7d", "pm25_now", "vuln"], "tracts": tracts, "summary": summary})
    print(summary)

if __name__ == "__main__":
    main()
