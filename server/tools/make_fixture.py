#!/usr/bin/env python3
"""Build a small synthetic msgstore.db fixture for parser/simulator tests."""

import os
import sqlite3

OUT = os.path.join(os.path.dirname(__file__), "fixtures", "msgstore.db")
os.makedirs(os.path.dirname(OUT), exist_ok=True)

if os.path.exists(OUT):
    os.remove(OUT)

conn = sqlite3.connect(OUT)
cur = conn.cursor()
cur.executescript(
    """
    CREATE TABLE jid (_id INTEGER PRIMARY KEY, raw_string TEXT);
    CREATE TABLE chat_list (key_remote_jid TEXT PRIMARY KEY, subject TEXT);
    CREATE TABLE message (
        _id INTEGER PRIMARY KEY AUTOINCREMENT,
        key_remote_jid TEXT,
        key_from_me INTEGER,
        data TEXT,
        timestamp INTEGER,
        message_type INTEGER DEFAULT 0,
        media_mime_type TEXT,
        media_name TEXT
    );
    """
)

jids = [
    (1, "919000000001@s.whatsapp.net"),
    (2, "919000000002@s.whatsapp.net"),
    (3, "120363000000000001@g.us"),
]
cur.executemany("INSERT INTO jid (_id, raw_string) VALUES (?, ?)", jids)
cur.execute("INSERT INTO chat_list (key_remote_jid, subject) VALUES (?, ?)",
            ("120363000000000001@g.us", "Lab Team"))

messages = [
    ("919000000001@s.whatsapp.net", 0, "Hi, this is the lab test message", 1700000000000, 0, None, None),
    ("919000000001@s.whatsapp.net", 1, "Received. Testing WhatsApp export.", 1700000060000, 0, None, None),
    ("919000000002@s.whatsapp.net", 0, "Photo attached", 1700000120000, 1, "image/jpeg", "IMG-2024.jpg"),
    ("120363000000000001@g.us", 0, "Group broadcast message", 1700000180000, 0, None, None),
]
cur.executemany(
    "INSERT INTO message (key_remote_jid, key_from_me, data, timestamp, message_type, media_mime_type, media_name) "
    "VALUES (?, ?, ?, ?, ?, ?, ?)",
    messages,
)
conn.commit()
conn.close()
print(f"wrote {OUT}")
