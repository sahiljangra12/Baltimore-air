"""Hourly snapshot of the CAMS air-quality forecast and the matching weather for central Baltimore.

The dashboard asks Open-Meteo live for the visitor's chosen location. When Open-Meteo is busy
(it returns "service overloaded" at peak times), the page falls back to this snapshot, which is
served from the same site and is never more than about an hour old.
"""
import json, os, time, urllib.request, urllib.parse

LAT, LON, TZ = 39.2904, -76.6122, "America/New_York"
AIRV = "pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,dust,uv_index,us_aqi,us_aqi_pm2_5,us_aqi_pm10,us_aqi_ozone,us_aqi_nitrogen_dioxide,us_aqi_sulphur_dioxide,us_aqi_carbon_monoxide"
WXV = "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation_probability,boundary_layer_height"
COMMON = dict(latitude=LAT, longitude=LON, past_days=92, forecast_days=5, timeformat="unixtime", timezone=TZ)
AIR = ["https://air-quality-api.open-meteo.com/v1/air-quality"]
WX = ["https://api.open-meteo.com/v1/forecast", "https://historical-forecast-api.open-meteo.com/v1/forecast"]

def get(hosts, params):
    q = urllib.parse.urlencode(params)
    for attempt in range(4):
        for h in hosts:
            try:
                with urllib.request.urlopen(f"{h}?{q}", timeout=60) as r:
                    d = json.load(r)
                if not d.get("error"): return d
            except Exception as e:
                print("retry", h, e)
        time.sleep(10 * (attempt + 1))
    raise SystemExit("Open-Meteo unavailable; keeping the previous snapshot")

air = get(AIR, dict(COMMON, hourly=AIRV, current=AIRV))
wx = get(WX, dict(COMMON, hourly=WXV, current="temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m",
                  wind_speed_unit="mph", temperature_unit="fahrenheit"))
os.makedirs("data", exist_ok=True)
with open("data/model_home.json", "w") as f:
    json.dump({"fetched": int(time.time()), "lat": LAT, "lon": LON, "air": air, "wx": wx}, f, separators=(",", ":"))
print("wrote data/model_home.json", os.path.getsize("data/model_home.json") // 1024, "KB")
