"""Bias-corrected ("MOS") forecasts for every monitor, with out-of-sample skill.

For each regulatory monitor and pollutant (PM2.5, O3, NO2):
  1. Get the CAMS forecast for that monitor's location (Open-Meteo, 31 days back, 5 days ahead).
  2. Fit   obs_t = b0 + b1*CAMS_t + b2*sin(2*pi*h/24) + b3*cos(2*pi*h/24) + e_t
     on the last 21 days of hourly pairs (least squares with a small ridge penalty).
  3. Forecast = fitted model + the latest observed error, decaying with an e-folding time of 6 h
     (so the first hours stay close to what the monitor is reading now).
  4. Backtest: re-fit at origins every 6 h over the last 7 days using only earlier data, predict
     the next 48 h, and compare four candidates (raw CAMS, CAMS minus its 7-day bias, the regression,
     the regression plus the decaying nowcast) with each other and with persistence. The candidate with
     the lowest out-of-sample RMSE is used for that monitor and pollutant. Prediction intervals are the
     10th/90th percentiles of its out-of-sample errors, by lead time.
"""
import csv, glob, json, math, os, time
from datetime import datetime, timezone
import numpy as np
from common import open_meteo, dump

POLS = {  # archive column, Open-Meteo variable, factor from µg/m³ to the monitor's unit
    "pm25": ("pm25", "pm2_5", 1.0),
    "o3": ("o3", "ozone", 24.45 / 48.00),
    "no2": ("no2", "nitrogen_dioxide", 24.45 / 46.01),
}
TRAIN_D, BACK_D, TAU, MAX_KM = 21, 7, 6.0, 60
H = 3600

def load_obs():
    obs = {}
    meta = {}
    for f in sorted(glob.glob("data/archive/*.csv")):
        for r in csv.DictReader(open(f)):
            t = int(datetime.strptime(r["time_utc"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc).timestamp())
            sid = r["aqsid"]
            for p, (col, _, _) in POLS.items():
                v = r.get(col)
                if v not in (None, ""):
                    v = float(v)
                    if v > -50: obs.setdefault((sid, p), {})[t] = max(v, 0.0)
    return obs

def design(cams, ts):
    hl = ((ts // H) - 5) % 24  # local standard time is close enough for a daily cycle
    w = 2 * np.pi * hl / 24
    return np.column_stack([np.ones_like(cams), cams, np.sin(w), np.cos(w)])

def fit(X, y, lam=1.0):
    P = np.eye(X.shape[1]) * lam; P[0, 0] = 0
    return np.linalg.solve(X.T @ X + P, X.T @ y)

def predict(beta, cams, ts, t_last, r0):
    base = design(cams, ts) @ beta
    lead = np.maximum(0, (ts - t_last) / H)
    return np.maximum(0, base + r0 * np.exp(-lead / TAU))

def main():
    st = json.load(open("data/stations_7d.json"))
    stations = [s for s in st["stations"] if s["dist_km"] <= MAX_KM]
    obs = load_obs()
    now = int(time.time()) // H * H
    # one multi-location request for all monitors
    res = open_meteo("/v1/air-quality", dict(
        latitude=",".join(f"{s['lat']:.4f}" for s in stations),
        longitude=",".join(f"{s['lon']:.4f}" for s in stations),
        hourly="pm2_5,ozone,nitrogen_dioxide", past_days=31, forecast_days=5, timeformat="unixtime"),
        ["https://air-quality-api.open-meteo.com"])
    if isinstance(res, dict): res = [res]
    out = []
    for s, m in zip(stations, res):
        ts_all = np.array(m["hourly"]["time"], dtype=np.int64)
        ent = {"id": s["id"], "name": s["name"], "lat": s["lat"], "lon": s["lon"], "dist_km": s["dist_km"], "pol": {}}
        for p, (_, var, fac) in POLS.items():
            o = obs.get((s["id"], p))
            if not o or len(o) < 96: continue
            cams = np.array([np.nan if v is None else v * fac for v in m["hourly"][var]], dtype=float)
            cmap = dict(zip(ts_all.tolist(), cams.tolist()))
            pairs = [(t, cmap[t], v) for t, v in o.items() if t in cmap and not math.isnan(cmap[t])]
            if len(pairs) < 96: continue
            pairs.sort()
            T = np.array([a for a, _, _ in pairs]); C = np.array([b for _, b, _ in pairs]); Y = np.array([c for _, _, c in pairs])
            t_last = int(max(o))
            # ---- backtest (rolling origin, out of sample) for each candidate method ----
            METHODS = ("raw", "bias", "mos", "mos_now")
            errs = {k: [] for k in METHODS + ("per",)}; bylead = {k: {} for k in METHODS}
            for origin in range(t_last - BACK_D * 86400, t_last - 6 * H, 6 * H):
                tr = (T <= origin) & (T > origin - TRAIN_D * 86400)
                if tr.sum() < 72 or origin not in o or origin not in cmap or math.isnan(cmap[origin]): continue
                te = (T > origin) & (T <= origin + 48 * H)
                if te.sum() < 12: continue
                b = fit(design(C[tr], T[tr]), Y[tr])
                r0 = o[origin] - (design(np.array([cmap[origin]]), np.array([origin])) @ b)[0]
                rec = (T <= origin) & (T > origin - 7 * 86400)
                bias = float(np.mean(C[rec] - Y[rec])) if rec.sum() >= 24 else 0.0
                preds = {"raw": C[te], "bias": np.maximum(0, C[te] - bias), "mos": predict(b, C[te], T[te], origin, 0.0), "mos_now": predict(b, C[te], T[te], origin, r0)}
                for k, pc in preds.items():
                    for tt, yy, pp in zip(T[te], Y[te], pc):
                        errs[k].append(pp - yy); bylead[k].setdefault(min(int((tt - origin) // H) // 6, 7), []).append(pp - yy)
                errs["per"].extend(o[origin] - Y[te])
            rm = lambda e: float(np.sqrt(np.mean(np.square(e)))) if len(e) else None
            best, sk = "raw", None
            if len(errs["raw"]) >= 48:
                scores = {k: rm(errs[k]) for k in METHODS}
                best = min(scores, key=scores.get)
                rc, rr, rp = scores[best], scores["raw"], rm(errs["per"])
                sk = {"n": len(errs["raw"]), "method": best, "rmse_cor": round(rc, 2), "rmse_raw": round(rr, 2), "rmse_per": round(rp, 2),
                      "rmse_all": {k: round(v, 2) for k, v in scores.items()},
                      "bias_cor": round(float(np.mean(errs[best])), 2), "bias_raw": round(float(np.mean(errs["raw"])), 2),
                      "skill_raw": round(1 - rc / rr, 3) if rr else None, "skill_per": round(1 - rc / rp, 3) if rp else None}
            # ---- final fit and 5-day forecast with the selected method ----
            tr = T > t_last - TRAIN_D * 86400
            b = fit(design(C[tr], T[tr]), Y[tr])
            r0 = o[t_last] - (design(np.array([cmap[t_last]]), np.array([t_last])) @ b)[0] if t_last in cmap and not math.isnan(cmap[t_last]) else 0.0
            fmask = (ts_all > t_last) & (ts_all <= now + 120 * H) & ~np.isnan(cams)
            ft = ts_all[fmask]; fc_raw = cams[fmask]
            rec = T > t_last - 7 * 86400
            bias = float(np.mean(C[rec] - Y[rec]))
            fc = {"raw": fc_raw, "bias": np.maximum(0, fc_raw - bias), "mos": predict(b, fc_raw, ft, t_last, 0.0), "mos_now": predict(b, fc_raw, ft, t_last, r0)}[best]
            # 80% interval from out-of-sample error quantiles by lead time (6-hour buckets)
            resid = Y[tr] - design(C[tr], T[tr]) @ b
            q10d, q90d = np.percentile(resid, 10), np.percentile(resid, 90)
            lo, hi = [], []
            for tt, v in zip(ft, fc):
                e = bylead[best].get(min(int((tt - t_last) // H) // 6, 7))
                if e and len(e) >= 20: a, c = np.percentile(e, 10), np.percentile(e, 90)   # error = pred - obs
                else: a, c = -q90d * 1.3, -q10d * 1.3
                lo.append(max(0, v - c)); hi.append(max(0, v - a))
            past = (T > t_last - 72 * H)
            ent["pol"][p] = {
                "t_last": int(t_last) * 1000, "obs_last": round(o[t_last], 1),
                "fc": {"t0": int(ft[0]) * 1000 if len(ft) else None, "raw": [round(float(x), 1) for x in fc_raw],
                       "cor": [round(float(x), 1) for x in fc], "lo": [round(float(x), 1) for x in lo], "hi": [round(float(x), 1) for x in hi]},
                "past": {"t0": int(T[past][0]) * 1000 if past.any() else None, "t": [int(x) for x in ((T[past] - T[past][0]) // H)] if past.any() else [],
                         "obs": [round(float(x), 1) for x in Y[past]], "raw": [round(float(x), 1) for x in C[past]]},
                "coef": [round(float(x), 3) for x in b], "bias7": round(bias, 2), "method": best, "n_train": int(tr.sum()), "skill": sk}
        if ent["pol"]: out.append(ent)
    os.makedirs("data", exist_ok=True)
    dump("data/mos.json", {"updated": int(time.time()), "train_days": TRAIN_D, "backtest_days": BACK_D, "tau_h": TAU, "stations": out})
    tot = [(e["name"], p, v["skill"]) for e in out for p, v in e["pol"].items() if v["skill"]]
    for n, p, k in tot: print(f"{n[:28]:28s} {p:4s} {k['method']:8s} rmse raw {k['rmse_raw']:6.2f} cor {k['rmse_cor']:6.2f} pers {k['rmse_per']:6.2f}  skill {k['skill_raw']:+.2f}", k['rmse_all'])
    print("stations", len(out), "size", os.path.getsize("data/mos.json") // 1024, "KB")

if __name__ == "__main__":
    main()
