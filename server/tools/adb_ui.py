#!/usr/bin/env python3
"""Small adb UI helper used to drive the on-device consent dialogs in the lab.

    python adb_ui.py dump            # list visible text nodes with tap coordinates
    python adb_ui.py tap "Start now" # tap the first node whose text contains the string
    python adb_ui.py activity        # print the current resumed activity
"""

import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ADB = os.environ.get(
    "ADB",
    os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk", "platform-tools", "adb.exe"),
)
REMOTE = "/sdcard/zero_ui.xml"
LOCAL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "ui.xml")


def run(args):
    return subprocess.run([ADB] + args, capture_output=True, text=True, stdin=subprocess.DEVNULL)


def dump():
    run(["shell", "uiautomator", "dump", REMOTE])
    result = run(["exec-out", "cat", REMOTE])
    if result.returncode != 0 or "<hierarchy" not in result.stdout:
        print(result.stderr or "dump failed", file=sys.stderr)
        raise SystemExit(1)
    os.makedirs(os.path.dirname(LOCAL), exist_ok=True)
    with open(LOCAL, "w", encoding="utf-8") as handle:
        handle.write(result.stdout)
    return ET.fromstring(result.stdout)


def center(bounds):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", bounds or "")
    if not match:
        return None
    x1, y1, x2, y2 = map(int, match.groups())
    return (x1 + x2) // 2, (y1 + y2) // 2


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    action = sys.argv[1]
    if action == "activity":
        out = run(["shell", "dumpsys", "activity", "activities"])
        for line in out.stdout.splitlines():
            if "mResumedActivity" in line or "topResumedActivity" in line:
                print(line.strip())
        return
    root = dump()
    nodes = []
    for node in root.iter("node"):
        text = (node.get("text") or "").strip()
        desc = (node.get("content-desc") or "").strip()
        label = text or desc
        bounds = node.get("bounds")
        point = center(bounds)
        if label and point:
            nodes.append((label, point, node.get("clickable")))

    if action == "dump":
        for label, point, clickable in nodes:
            print(f"{point[0]:>5},{point[1]:<5} clickable={clickable:<5} {label}")
        return

    if action == "nodes":
        for node in root.iter("node"):
            print(
                f"{node.get('bounds')} class={node.get('class')} clickable={node.get('clickable')} "
                f"text={node.get('text')!r} desc={node.get('content-desc')!r} id={node.get('resource-id')}"
            )
        return

    if action == "tap":
        if len(sys.argv) < 3:
            print("usage: adb_ui.py tap <text>", file=sys.stderr)
            raise SystemExit(2)
        needle = sys.argv[2].lower()
        for label, point, clickable in nodes:
            if needle in label.lower():
                print(f"tap {point[0]},{point[1]} -> {label}")
                run(["shell", "input", "tap", str(point[0]), str(point[1])])
                return
        print(f"no node containing {needle!r}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
