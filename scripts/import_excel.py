"""One-off: write the stations and items from the line-check workbook into server/seed/seed.json.
(The pictures embedded in the workbook are only the header logo, so none are imported.)
Usage: python3 scripts/import_excel.py "data/<workbook>.xlsx" ["<sheet name>"]
"""
import json, re, sys
from pathlib import Path
import openpyxl

SHEET = sys.argv[2] if len(sys.argv) > 2 else "line check  hitech "
src = sys.argv[1]
out = Path(__file__).resolve().parent.parent / "server" / "seed"
out.mkdir(parents=True, exist_ok=True)

ws = openpyxl.load_workbook(src)[SHEET]
clean = lambda v: re.sub(r"\s+", " ", str(v)).strip() if v is not None else ""

stations = []
for row in ws.iter_rows(min_row=6, max_col=5):
    a, b, c, d, e = (clean(x.value) for x in row)
    if not a:
        continue
    is_header = b == "Temp" or not (b or c or d or e)
    if is_header:
        stations.append({"name": a, "items": []})
        continue
    if a == "KDS" and b == "KDS":
        b = ""
    item = {"name": a, "temp": b, "shelf_life": c, "utensil": d, "quality": e, "image": None}
    stations[-1]["items"].append(item)

# Several sections share one name; label repeats by the station they follow.
seen = {}
for i, s in enumerate(stations):
    seen.setdefault(s["name"], []).append(i)
for name, idxs in seen.items():
    if len(idxs) > 1:
        for i in idxs:
            prev = stations[i - 1]["name"].split("(")[0].split("/")[0].strip().title()
            stations[i]["name"] = f"{name} · after {prev}"

stations = [s for s in stations if s["items"]]
seed_file = out / "seed.json"
seed = json.loads(seed_file.read_text()) if seed_file.exists() else {}
seed["stations"] = stations  # starter codes and tags in the file are left as they are
seed_file.write_text(json.dumps(seed, ensure_ascii=False, indent=1))
for s in stations:
    print(f'{len(s["items"]):3d}  {s["name"]}')
print("total", sum(len(s["items"]) for s in stations))
