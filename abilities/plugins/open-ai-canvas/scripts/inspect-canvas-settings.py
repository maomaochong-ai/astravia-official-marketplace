"""只读看一眼画布 SQLite 里的设置行：注册开关是环境变量生效，还是已经被写入库。

用法（Windows 本机）：
  C:\\MyTools\\Python\\Python313\\python.exe scripts/inspect-canvas-settings.py [db 路径]
"""
import os
import sqlite3
import sys

default = os.path.expanduser(
    r"~\.astravia\plugin-services\open-ai-canvas\open-ai-canvas\data\open_ai_canvas.db"
)
path = sys.argv[1] if len(sys.argv) > 1 else default
conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
cur = conn.cursor()

tables = [row[0] for row in cur.execute("select name from sqlite_master where type='table'")]
print("tables:", ", ".join(tables))

if "system_settings" in tables:
    for key, value in cur.execute("select key, value_json from system_settings"):
        print(f"\n{key}:\n  {str(value)[:400]}")
else:
    print("no system_settings table")

if "users" in tables:
    print("\nusers:", list(cur.execute("select username, role from users limit 5")))

conn.close()
