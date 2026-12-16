"""A sample ResinCraft stream extension (Python 3.9+, `pip install websockets`).

Prints every event from ResinCraft's event feed, and shows where to do your own action on a gift, bits or a
Super Chat. The address: the first argument, else RESIN_FEED, else it asks (and keeps it in address.txt).

    python print_events.py "ws://127.0.0.1:47621/events?key=..."
"""

import asyncio
import json
import os
import sys

import websockets

HERE = os.path.dirname(sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__))
SAVED = os.path.join(HERE, "address.txt")


def address() -> str:
    given = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("RESIN_FEED", "")
    if not given and os.path.exists(SAVED):
        given = open(SAVED, encoding="utf-8").read().strip()
    if given:
        return given
    typed = input("Paste the address from ResinCraft (Settings > Streaming > Extensions > Copy address): ").strip()
    with open(SAVED, "w", encoding="utf-8") as f:
        f.write(typed)
    return typed


def on_event(e: dict) -> None:
    what = e.get("text") or e.get("amount") or ""
    count = f" x{e['count']}" if e.get("count") else ""
    test = "[test] " if e.get("test") else ""
    print(f"{test}{e['platform']} {e['kind']} {e.get('user') or '(anonymous)'}{count} {what}", flush=True)
    if e["kind"] in ("gift", "bits", "superchat"):
        print("  -> do your action here", flush=True)


async def main() -> None:
    url = address()
    while True:
        try:
            async with websockets.connect(url) as ws:
                print("Connected to ResinCraft. Waiting for events (Ctrl+C to stop)...", flush=True)
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg.get("type") == "event":
                        on_event(msg)
        except (OSError, websockets.ConnectionClosed, websockets.InvalidStatus):
            print("Not connected. Is ResinCraft open with Stream chat and the event feed on? Trying again...", flush=True)
            await asyncio.sleep(3)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
