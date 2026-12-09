"""Neighbourhood layer for Baltimore City: census tracts with population, health and income.

- Tract polygons: U.S. Census TIGERweb (Tracts_Blocks, layer 0).
- Adult asthma and COPD prevalence: CDC PLACES, tract release (BRFSS-based model estimates).
- Median household income and poverty rate: ACS 5-year, from Esri Living Atlas copies of the Census tables.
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
    # ACS 5-year income and poverty, via Esri's public Living Atlas copies of the Census tables
    # (the Census API itself now requires a key)
    acs = {}; acs_year = None
    base = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/{}/FeatureServer/2/query?"
    qq = lambda fields: urllib.parse.urlencode(dict(where="GEOID LIKE '24510%'", outFields=fields, returnGeometry="false", f="json", resultRecordCount=2000))
    try:
        for f in get_json(base.format("ACS_Poverty_by_Age_Boundaries") + qq("GEOID,B17020_001E,B17020_calc_pctPovE"))["features"]:
            a = f["attributes"]; acs.setdefault(a["GEOID"], {})["poverty"] = a["B17020_calc_pctPovE"]; acs[a["GEOID"]]["pop"] = a["B17020_001E"]
        for f in get_json(base.format("ACS_Median_Income_by_Race_and_Age_Selp_Emp_Boundaries") + qq("GEOID,B19049_001E"))["features"]:
            a = f["attributes"]; acs.setdefault(a["GEOID"], {})["income"] = a["B19049_001E"]
        acs_year = "ACS 5-year (latest, via Esri Living Atlas)"
    except Exception as e: print("acs", e)
    feats = []
    for f in g["features"]:
        gid = f["properties"]["GEOID"]; p = places.get(gid, {}); a = acs.get(gid, {})
        pop = a.get("pop") or p.get("pop") or 0
        if pop < 50: continue           # parks, the harbour, industrial tracts with no residents
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "geoid": gid, "name": "Tract " + f["properties"]["BASENAME"], "pop": pop,
            "asthma": p.get("CASTHMA"), "copd": p.get("COPD"), "income": a.get("income"), "poverty": a.get("poverty")}})
    dump(OUT, {"type": "FeatureCollection", "meta": {"places_year": next(iter(places.values()), {}).get("year"), "acs": acs_year,
              "fetched": int(time.time())}, "features": feats})
    print("tracts", len(feats), "size", os.path.getsize(OUT) // 1024, "KB")

if __name__ == "__main__":
    main()
