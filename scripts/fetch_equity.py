"""Neighbourhood layer for Baltimore City: census tracts with population, health and income.

- Tract polygons: U.S. Census TIGERweb (Tracts_Blocks, layer 0).
- Adult asthma and COPD prevalence: CDC PLACES, tract release (BRFSS-based model estimates).
- Traffic proximity: share of each tract within 200 m of a motorway, trunk or primary road
  (OpenStreetMap via the Overpass API), the kind of indicator EPA EJScreen uses.
- Median household income and poverty rate: ACS 5-year, from Esri Living Atlas copies of the Census tables.
Runs only when the file is missing or older than 30 days.
"""
import json, os, sys, time, urllib.parse
from common import get_json, dump

OUT = "data/tracts.geojson"

def near_road_shares(features, buf_m=200, step_m=120):
    """Share of each tract's area (sampled on a 120 m grid) lying within 200 m of a major road."""
    import math
    q = '[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|motorway_link|trunk_link|primary_link)$"](39.17,-76.74,39.40,-76.50);out geom;'
    d = None
    for attempt in range(3):
        for host in ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"):
            try: d = get_json(host, timeout=150, tries=2, wait=20, data=urllib.parse.urlencode({"data": q}).encode()); break
            except Exception as e: print("overpass", host, e)
        if d: break
        time.sleep(30)
    if d is None:   # keep last month's values rather than losing the layer
        try:
            old = json.load(open(OUT)); return {f["properties"]["geoid"]: f["properties"].get("near_road") for f in old["features"]}
        except Exception: return {}
    lat0 = 39.29; kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
    P = lambda lo, la: ((lo + 76.6) * kx, (la - lat0) * ky)
    segs = []
    for w in d.get("elements", []):
        g = w.get("geometry") or []
        for a, b in zip(g, g[1:]): segs.append((*P(a["lon"], a["lat"]), *P(b["lon"], b["lat"])))
    cell = 400; grid = {}
    for k, (x1, y1, x2, y2) in enumerate(segs):
        for gx in range(int(min(x1, x2) // cell) - 1, int(max(x1, x2) // cell) + 2):
            for gy in range(int(min(y1, y2) // cell) - 1, int(max(y1, y2) // cell) + 2): grid.setdefault((gx, gy), []).append(k)
    def dist(px, py, s):
        x1, y1, x2, y2 = s; dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / L))
        return math.hypot(px - x1 - t * dx, py - y1 - t * dy)
    def inside(x, y, ring):
        c = False
        for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay + 1e-12) + ax: c = not c
        return c
    out = {}
    for f in features:
        geom = f["geometry"]; polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        rings = [[P(*c) for c in poly[0]] for poly in polys]
        xs = [x for r in rings for x, _ in r]; ys = [y for r in rings for _, y in r]
        n = near = 0; x = min(xs)
        while x <= max(xs):
            y = min(ys)
            while y <= max(ys):
                if any(inside(x, y, r) for r in rings):
                    n += 1
                    if any(dist(x, y, segs[k]) <= buf_m for k in grid.get((int(x // cell), int(y // cell)), [])): near += 1
                y += step_m
            x += step_m
        if n: out[f["properties"]["GEOID"]] = round(100 * near / n, 1)
    print("major-road segments", len(segs), "tracts scored", len(out))
    return out

def main():
    if os.path.exists(OUT) and time.time() - os.path.getmtime(OUT) < 30 * 86400 and "--force" not in sys.argv:
        print("tracts fresh, skipping"); return
    q = urllib.parse.urlencode(dict(where="STATE='24' AND COUNTY='510'", outFields="GEOID,BASENAME", returnGeometry="true",
                                    outSR=4326, geometryPrecision=4, maxAllowableOffset=0.0002, f="geojson"))
    g = get_json(f"https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/0/query?{q}", timeout=120)
    places = {}
    rows = get_json("https://data.cdc.gov/resource/cwsq-ngmh.json?" + urllib.parse.urlencode(
        {"countyfips": "24510", "$where": "measureid in('CASTHMA','COPD')", "$limit": 5000}))
    for r in rows:
        d = places.setdefault(r["locationname"], {}); d[r["measureid"]] = float(r["data_value"]); d["pop"] = int(float(r.get("totalpopulation") or 0)); d["year"] = r["year"]
    # ACS 5-year income and poverty, via Esri's public Living Atlas copies of the Census tables
    # (the Census API itself now requires a key)
    acs = {}; acs_year = None
    base = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/{}/FeatureServer/2/query?"
    def pages(svc, fields):
        off = 0
        while True:
            d = get_json(base.format(svc) + urllib.parse.urlencode(dict(where="GEOID LIKE '24510%'", outFields=fields, returnGeometry="false",
                                                                          f="json", resultOffset=off, resultRecordCount=1000, orderByFields="GEOID")))
            feats = d.get("features", [])
            yield from feats
            if not feats or not d.get("exceededTransferLimit"): break
            off += len(feats)
    try:
        for f in pages("ACS_Poverty_by_Age_Boundaries", "GEOID,B17020_001E,B17020_calc_pctPovE"):
            a = f["attributes"]; acs.setdefault(a["GEOID"], {})["poverty"] = a["B17020_calc_pctPovE"]; acs[a["GEOID"]]["pop"] = a["B17020_001E"]
        for f in pages("ACS_Median_Income_by_Race_and_Age_Selp_Emp_Boundaries", "GEOID,B19049_001E"):
            a = f["attributes"]; acs.setdefault(a["GEOID"], {})["income"] = a["B19049_001E"]
        print("acs tracts", len(acs))
        acs_year = "ACS 5-year (latest, via Esri Living Atlas)"
    except Exception as e: print("acs", e)
    roads = near_road_shares(g["features"])
    feats = []
    for f in g["features"]:
        gid = f["properties"]["GEOID"]; p = places.get(gid, {}); a = acs.get(gid, {})
        pop = a.get("pop") or p.get("pop") or 0
        if pop < 50: continue           # parks, the harbour, industrial tracts with no residents
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "geoid": gid, "name": "Tract " + f["properties"]["BASENAME"], "pop": pop,
            "asthma": p.get("CASTHMA"), "copd": p.get("COPD"), "income": a.get("income"), "poverty": a.get("poverty"),
            "near_road": roads.get(gid)}})
    dump(OUT, {"type": "FeatureCollection", "meta": {"places_year": next(iter(places.values()), {}).get("year"), "acs": acs_year,
              "fetched": int(time.time())}, "features": feats})
    print("tracts", len(feats), "size", os.path.getsize(OUT) // 1024, "KB")

if __name__ == "__main__":
    main()
