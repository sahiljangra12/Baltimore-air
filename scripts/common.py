"""Small helpers shared by the data scripts (standard library only)."""
import json, math, time, urllib.request, urllib.parse

UA = {"User-Agent": "baltimore-air/1.0 (+https://sahiljangra12.github.io/Baltimore-air/)"}

def http(url, timeout=60, tries=3, wait=8, data=None):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA, data=data)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            last = e; print("retry", i + 1, url[:120], e); time.sleep(wait * (i + 1))
    raise last

def get_json(url, **kw):
    d = json.loads(http(url, **kw))
    if isinstance(d, dict) and d.get("error"):
        raise RuntimeError(d.get("reason", "error"))
    return d

def open_meteo(path, params, hosts):
    """Try each Open-Meteo host in turn (the main one is sometimes overloaded)."""
    q = urllib.parse.urlencode(params, safe=",")
    last = None
    for attempt in range(3):
        for h in hosts:
            try:
                return get_json(f"{h}{path}?{q}", tries=1, timeout=90)
            except Exception as e:
                last = e; print("open-meteo", h, e)
        time.sleep(15 * (attempt + 1))
    raise last

def hav_km(a, b, c, d):
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

def dump(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, separators=(",", ":"), allow_nan=False)
