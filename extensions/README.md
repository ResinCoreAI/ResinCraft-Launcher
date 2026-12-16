# Stream extensions

Programs that use ResinCraft's event feed (Settings → Streaming → Extensions). The feed and its messages:
[docs/stream-extensions.md](../docs/stream-extensions.md).

| Folder | What it is |
|---|---|
| [`stream-actions`](stream-actions) | **Resin Stream Actions**, a Windows app: Twitch, YouTube and TikTok events run Minecraft commands by your rules |
| [`samples/rust`](samples/rust) | Prints every event. `cargo build --release` makes `print-events.exe` |
| [`samples/node`](samples/node) | The same in Node.js 22+, nothing to install. `node print-events.js "<address>"` |
| [`samples/python`](samples/python) | The same in Python. `pip install websockets`, then `python print_events.py "<address>"` (`pyinstaller --onefile` makes an .exe) |
| [`samples/csharp`](samples/csharp) | The same in C# (.NET 8). `dotnet run -- "<address>"` |

Each sample takes the address from its first argument, else the `RESIN_FEED` environment variable, else it asks and
keeps it in `address.txt` next to it.
