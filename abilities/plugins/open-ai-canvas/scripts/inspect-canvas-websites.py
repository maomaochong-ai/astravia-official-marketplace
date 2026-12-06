"""只读看 website 表与渠道归属：确认 PATCH 之后渠道是否被挪到别的 website。

用法：python scripts/inspect-canvas-websites.py
"""
import os
import sqlite3

db = os.path.expanduser(
    r"~\.astravia\plugin-services\open-ai-canvas\open-ai-canvas\data\open_ai_canvas.db"
)
conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
cur = conn.cursor()

tables = [row[0] for row in cur.execute("select name from sqlite_master where type='table' and name like '%website%'")]
print("website tables:", tables)

for table in tables:
    cols = [row[1] for row in cur.execute(f"pragma table_info({table})")]
    print(f"\n{table} columns:", ", ".join(cols))
    for row in cur.execute(f"select * from {table} limit 5"):
        print(dict(zip(cols, row)))

for row in cur.execute("select id, name, website_id from model_channels"):
    print("\nchannel:", dict(zip(["id", "name", "website_id"], row)))

conn.close()
