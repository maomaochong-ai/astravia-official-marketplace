"""只读检查画布渠道行：base_url 与 api_key 是否写进去了。

用法：
  python scripts/inspect-canvas-channel.py [db 路径] [渠道 id 前缀]
"""
import os
import sqlite3
import sys

default = os.path.expanduser(
    r"~\.astravia\plugin-services\open-ai-canvas\open-ai-canvas\data\open_ai_canvas.db"
)
path = sys.argv[1] if len(sys.argv) > 1 else default
prefix = sys.argv[2] if len(sys.argv) > 2 else "CHANNEL_"

conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
cur = conn.cursor()
cols = [row[1] for row in cur.execute("pragma table_info(model_channels)")]
print("model_channels columns:", ", ".join(cols))
pick = [c for c in ("id", "name", "base_url", "api_key", "api_format", "enabled", "website_id", "scope") if c in cols]
sql = f"select {', '.join(pick)} from model_channels where id like ?"
for row in cur.execute(sql, (prefix + "%",)):
    record = dict(zip(pick, row))
    key = record.get("api_key")
    if isinstance(key, str) and len(key) > 8:
        record["api_key"] = f"<len {len(key)}, prefix {key[:6]}…>"
    print(record)
conn.close()
