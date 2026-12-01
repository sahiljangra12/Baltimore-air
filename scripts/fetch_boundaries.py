#!/usr/bin/env python3
"""
Baltimore Air: administrative boundaries for the maps.

Downloads county and state polygons around Baltimore from the U.S. Census Bureau
TIGERweb service (State_County MapServer), simplified on the server, rounds
coordinates to 3 decimals (~100 m), and writes data/boundaries.geojson.
Run once, or whenever boundaries should be refreshed. Standard library only.
"""
import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "boundaries.geojson")
BASE = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer"
BBOX = "-77.9,38.3,-75.3,40.25"  # matches the dashboard's 90 km study area


def query(layer, fields, offset):
    params = {
        "where": "1=1", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects", "outFields": fields, "returnGeometry": "true",
        "outSR": "4326", "maxAllowableOffset": str(offset), "geometryPrecision": "4", "f": "geojson",
    }
    url = f"{BASE}/{layer}/query?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "baltimore-air-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def r3(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], 3), round(c[1], 3)]
    return [r3(x) for x in c]


def dedupe(ring):
    out = []
    for p in ring:
        if not out or p != out[-1]:
            out.append(p)
    return out


def clean(g):
    co = r3(g["coordinates"])
    if g["type"] == "Polygon":
        co = [dedupe(r) for r in co]
    else:
        co = [[dedupe(r) for r in poly] for poly in co]
    return {"type": g["type"], "coordinates": co}


def main():
    counties = query(1, "NAME,GEOID", 0.0015)   # layer 1 = Counties (current)
    states = query(0, "NAME,STUSAB", 0.003)     # layer 0 = States (current)
    feats = [{"type": "Feature", "properties": {"name": f["properties"]["NAME"], "geoid": f["properties"]["GEOID"], "kind": "county"},
              "geometry": clean(f["geometry"])} for f in counties["features"]]
    feats += [{"type": "Feature", "properties": {"name": f["properties"]["NAME"], "abbr": f["properties"]["STUSAB"], "kind": "state"},
               "geometry": clean(f["geometry"])} for f in states["features"]]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump({"type": "FeatureCollection", "source": "U.S. Census Bureau TIGERweb State_County, simplified", "features": feats}, f, separators=(",", ":"))
    print(f"wrote {OUT}: {len(counties['features'])} counties, {len(states['features'])} states")


if __name__ == "__main__":
    main()
