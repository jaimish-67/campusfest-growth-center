"""Convert the source workbook (read-only copy in data/) into src/data/seed.json.
Usage: python3 -I scripts/xlsx_to_json.py "data/Attendee Dataset.xlsx" src/data/seed.json
All timestamps in the workbook are IST wall-clock; we emit ISO strings with +05:30."""
import sys, json, math
import pandas as pd

src, out = sys.argv[1], sys.argv[2]
DATE_ONLY = {("Daily Marketing", "activity_date"), ("Event", "history_start"), ("Event", "history_end")}
book = pd.read_excel(src, sheet_name=None)
res = {}
for sheet, df in book.items():
    cols = list(df.columns)
    rows = []
    for rec in df.itertuples(index=False):
        row = []
        for c, v in zip(cols, rec):
            if v is None or (isinstance(v, float) and math.isnan(v)) or (v is pd.NaT):
                row.append(None)
            elif isinstance(v, pd.Timestamp):
                row.append(v.strftime("%Y-%m-%d") if (sheet, c) in DATE_ONLY else v.strftime("%Y-%m-%dT%H:%M:%S+05:30"))
            elif hasattr(v, "item"):
                row.append(v.item())
            else:
                row.append(v)
        rows.append(row)
    res[sheet] = {"columns": cols, "rows": rows}
with open(out, "w") as f:
    json.dump(res, f, separators=(",", ":"), ensure_ascii=False)
print({k: len(v["rows"]) for k, v in res.items()})
