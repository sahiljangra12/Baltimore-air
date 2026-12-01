# Baltimore Air

**Live:** https://sahiljangra12.github.io/Baltimore-air/

A real-time air-quality dashboard for Baltimore, built by Sahil Lab. It extends the idea of the JHU IDIES Baltimore air-quality dashboard.

| | JHU IDIES real-time page | Baltimore Air |
|---|---|---|
| Pollutants | PM2.5 (O₃ listed) | PM2.5, PM10, O₃, NO₂, CO, SO₂, dust, UV |
| Monitors | 2 MDE sites | Every EPA/MDE/DC monitor within 90 km, on a live map |
| Forecast | — | 5-day hourly forecast, plus daily peak AQI |
| History | 24 h / 7 d chart | 92 days of model history, plus a 7-day monitor replay and a permanent hourly archive |
| Planning | — | Best 2-hour windows to be outside (AQI, UV, rain, temperature) |
| Analysis | — | Pollution rose, hour × weekday fingerprint, AQI calendar, mixing-height effect |
| Validation | — | Model vs. monitor: r, bias, RMSE |
| Regional | — | 12 Mid-Atlantic cities, now and 3-day peaks |
| Location | Baltimore City | Any point: click the map or use GPS |
| Data | View only | CSV downloads, open archive |

## How it works

- **`scripts/fetch_airnow.py`** (standard-library Python) runs hourly from **GitHub Actions** (`.github/workflows/update-data.yml`). It downloads the public AirNow `HourlyAQObs` files, which need no API key. It keeps every station within 90 km of Baltimore, writes a rolling 7-day `data/stations_7d.json`, and appends each hour to `data/archive/YYYY-MM.csv`.
- **The browser** calls Open-Meteo for CAMS air-quality model data (92 days back, 5 days ahead) and for weather (wind, mixing height, rain, temperature).
- It is a static site (`index.html`, `assets/`) served by GitHub Pages, using Leaflet and Chart.js.

## Caveats

AirNow observations are preliminary. The interpolated surface is only indicative, because it uses few stations. The CAMS model (~40 km grid) cannot resolve street-level hot spots. For health decisions, use official MDE and AirNow alerts.

## Run locally

```bash
python scripts/fetch_airnow.py     # builds data/
python -m http.server 8000         # open http://localhost:8000
```
