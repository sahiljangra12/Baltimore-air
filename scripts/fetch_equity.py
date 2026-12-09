"""Neighbourhood layer for Baltimore City: census tracts with population, health and income.

- Tract polygons: U.S. Census TIGERweb (Tracts_Blocks, layer 0).
- Adult asthma and COPD prevalence: CDC PLACES, tract release (BRFSS-based model estimates).
- Median household income and poverty rate: ACS 5-year (U.S. Census API).
Runs only when the file is missing or older than 30 days.
"""
import json, os, sys, time, urllib.parse
from common import get_json, dump

OUT = "data/tracts.geojson"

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
    acs = {}
    for yr in (2023, 2022):
        try:
            a = get_json(f"https://api.census.gov/data/{yr}/acs/acs5?get=B01003_001E,B19013_001E,B17001_001E,B17001_002E&for=tract:*&in=state:24%20county:510")
            hdr = a[0]
            for r in a[1:]:
                d = dict(zip(hdr, r)); gid = "24510" + d["tract"]
                inc = int(d["B19013_001E"]); pt = int(d["B17001_001E"]); pp = int(d["B17001_002E"])
                acs[gid] = {"pop": int(d["B01003_001E"]), "income": inc if inc > 0 else None, "poverty": round(100 * pp / pt, 1) if pt > 0 else None}
            acs_year = yr; break
        except Exception as e:
            print("acs", yr, e)
            try:
                from common import http
                print(http(f"https://api.census.gov/data/{yr}/acs/acs5?get=B01003_001E&for=tract:*&in=state:24%20county:510", tries=1)[:300])
            except Exception as e2: print("acs raw", e2)
    feats = []
    for f in g["features"]:
        gid = f["properties"]["GEOID"]; p = places.get(gid, {}); a = acs.get(gid, {})
        pop = a.get("pop") or p.get("pop") or 0
        if pop < 50: continue           # parks, the harbour, industrial tracts with no residents
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "geoid": gid, "name": "Tract " + f["properties"]["BASENAME"], "pop": pop,
            "asthma": p.get("CASTHMA"), "copd": p.get("COPD"), "income": a.get("income"), "poverty": a.get("poverty")}})
    dump(OUT, {"type": "FeatureCollection", "meta": {"places_year": next(iter(places.values()), {}).get("year"), "acs_year": acs_year if acs else None,
              "fetched": int(time.time())}, "features": feats})
    print("tracts", len(feats), "size", os.path.getsize(OUT) // 1024, "KB")

if __name__ == "__main__":
    main()
