#!/usr/bin/env python3
"""Export a pulled plaintext WhatsApp msgstore.db to JSON or CSV.

Usage:
    python wa_export.py path/to/com.whatsapp__msgstore.db [-o out.json] [--csv out.csv]
    python wa_export.py msgstore.db --list-chats

The script expects the plaintext SQLite database that WhatsApp keeps at
/data/data/com.whatsapp/databases/msgstore.db on a rooted test device.
Encrypted backups (msgstore.db.crypt14) are detected and rejected with a clear
message; decrypt them with your lab's authorized recovery tooling first.
"""

import argparse
import csv
import json
import os
import sqlite3
import sys


def fail(message):
    print(f"error: {message}", file=sys.stderr)
    raise SystemExit(2)


def table_columns(conn, table):
    try:
        rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    except sqlite3.DatabaseError:
        return []
    return [row[1] for row in rows]


def detect_schema(conn):
    columns = table_columns(conn, "message")
    if not columns:
        fail("no 'message' table found — this does not look like a WhatsApp msgstore.db")
    new_schema = "chat_row_id" in columns
    return {"new": new_schema, "columns": columns}


def load_jids(conn):
    mapping = {}
    if table_columns(conn, "jid"):
        for row in conn.execute("SELECT _id, raw_string FROM jid"):
            mapping[row[0]] = row[1]
    return mapping


def load_chat_names(conn):
    names = {}
    if table_columns(conn, "chat_list"):
        for jid, subject in conn.execute("SELECT key_remote_jid, subject FROM chat_list"):
            if subject:
                names[jid] = subject
    return names


def load_wa_contacts(db_path):
    """Optional wa.db next to msgstore.db provides contact display names."""
    directory = os.path.dirname(os.path.abspath(db_path))
    candidates = [f for f in os.listdir(directory) if f.endswith("__wa.db") or f == "wa.db"]
    contacts = {}
    for name in candidates:
        try:
            conn = sqlite3.connect(os.path.join(directory, name))
            for jid, display, wa_name in conn.execute("SELECT jid, display_name, wa_name FROM wa_contacts"):
                contacts[jid] = display or wa_name or jid
            conn.close()
        except sqlite3.Error:
            continue
    return contacts


def message_type(row):
    if row.get("media_mime_type"):
        return row["media_mime_type"].split("/")[0]
    if row.get("message_type") not in (None, 0, ""):
        return f"type-{row['message_type']}"
    return "text"


def export_db(db_path):
    header = b""
    with open(db_path, "rb") as handle:
        header = handle.read(16)
    if header.startswith(b"\x00\x00\x00"):
        fail("this is an encrypted backup (crypt14/15), not a plaintext SQLite db")
    if not header.startswith(b"SQLite format 3"):
        fail("file is not a SQLite database")

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    schema = detect_schema(conn)
    jids = load_jids(conn)
    chat_names = load_chat_names(conn)
    contacts = load_wa_contacts(db_path)

    if schema["new"]:
        query = """
            SELECT m._id AS id, c.jid AS jid, m.from_me AS from_me, m.text_data AS text,
                   m.timestamp AS ts, m.message_type AS message_type, m.media_mime_type AS media_mime_type,
                   m.media_name AS media_name
            FROM message m
            JOIN chat c ON c._id = m.chat_row_id
            ORDER BY m.timestamp ASC
        """
    else:
        query = """
            SELECT _id AS id, key_remote_jid AS jid, key_from_me AS from_me, data AS text,
                   timestamp AS ts, message_type AS message_type, media_mime_type AS media_mime_type,
                   media_name AS media_name
            FROM message
            ORDER BY timestamp ASC
        """

    chats = {}
    total = 0
    try:
        for row in conn.execute(query):
            jid = row["jid"] or "unknown"
            phone = jids.get(jid, jid)
            entry = chats.setdefault(phone, {
                "jid": phone,
                "name": contacts.get(phone) or chat_names.get(jid) or phone,
                "messages": [],
            })
            entry["messages"].append({
                "id": row["id"],
                "ts": row["ts"],
                "fromMe": bool(row["from_me"]),
                "type": message_type(dict(row)),
                "text": row["text"] or "",
                "media": row["media_name"] or None,
            })
            total += 1
    except sqlite3.DatabaseError as exc:
        fail(f"query failed: {exc}")
    finally:
        conn.close()

    result = {
        "source": os.path.abspath(db_path),
        "exported_at": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "message_count": total,
        "chat_count": len(chats),
        "chats": list(chats.values()),
    }
    return result


def write_csv(result, target):
    with open(target, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["chat_jid", "chat_name", "timestamp", "from_me", "type", "text", "media"])
        for chat in result["chats"]:
            for msg in chat["messages"]:
                writer.writerow([
                    chat["jid"], chat["name"], msg["ts"], msg["fromMe"],
                    msg["type"], msg["text"], msg["media"] or "",
                ])


def main():
    parser = argparse.ArgumentParser(description="Export plaintext WhatsApp msgstore.db")
    parser.add_argument("db", help="path to msgstore.db")
    parser.add_argument("-o", "--output", help="JSON output path (default: alongside db)")
    parser.add_argument("--csv", help="optional CSV output path")
    parser.add_argument("--list-chats", action="store_true", help="print chat summary only")
    args = parser.parse_args()

    if not os.path.isfile(args.db):
        fail(f"no such file: {args.db}")

    result = export_db(args.db)
    if args.list_chats:
        for chat in result["chats"]:
            print(f"{chat['jid']:<30} {chat['name']:<24} {len(chat['messages'])} messages")
        print(f"total: {result['message_count']} messages in {result['chat_count']} chats")
        return

    output = args.output or os.path.splitext(args.db)[0] + ".json"
    with open(output, "w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
    print(f"wrote {output}: {result['message_count']} messages / {result['chat_count']} chats")

    if args.csv:
        write_csv(result, args.csv)
        print(f"wrote {args.csv}")


if __name__ == "__main__":
    main()
