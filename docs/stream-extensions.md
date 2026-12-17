# Stream extensions: the event feed

ResinCraft shows your stream's **chat** over the game and in OBS. Everything else (follows, subs, gifted subs, bits,
Super Chats, memberships, raids, TikTok gifts, likes and viewer joins) goes to **extensions**: programs you write
yourself (an .exe, a script, a bot) that do what you want when something happens, like spawning mobs, playing a
sound or changing a light.

ResinCraft connects to Twitch, YouTube and TikTok for you. Your extension only listens to one local feed and gets the
same events from every platform, in one shape. It can also send Minecraft commands back, to the game you play from
ResinCraft or a server ResinCraft hosts.

Two are ready to use, in [`extensions/`](../extensions):

- **Resin Stream Actions** (`extensions/stream-actions`): a Windows app with rules. A gift, bits, a Super Chat, a sub,
  a raid or a chat word runs Minecraft commands, with a speed limit, an allow-list, Pause and a Try button per rule.
- **Sample extensions** (`extensions/samples`): small programs in Rust, Node.js, Python and C# that print every event,
  to start your own from.

## Turn it on

1. Settings → Streaming → **Stream chat** on, and connect your platforms.
2. Settings → Streaming → Extensions → **Event feed for extensions** on.
3. **Copy address**. It looks like this:

   ```
   ws://127.0.0.1:47621/events?key=<your key>
   ```

4. Give that address to your extension. **Send test events** sends one of each event so you can try it without
   going live.

The feed runs while ResinCraft is open and Stream chat is on. **New key** makes a new address; programs using the old
one are cut off.

## Rules

- It's a WebSocket on `127.0.0.1` only: nothing outside your PC can reach it.
- It needs the key, either in the address (`?key=…`) or as a header (`Authorization: Bearer <key>`). Keep the key to
  yourself.
- Web pages can't connect (a request with a browser `Origin` header is turned down), so a site you visit can't listen
  in. Programs (Node, Python, C#, Go, Rust, …) send no Origin and connect fine.
- Your program can send two messages (below): ask where commands can go, and send a command. Anything else it sends
  is ignored. Answer pings as your WebSocket library does by itself.
- If ResinCraft closes or restarts the feed, connect again (wait a few seconds between tries).

## Messages

Every message is one JSON object in a text frame, with a `type`.

### `hello`, once, when you connect

```json
{ "type": "hello", "app": "ResinCraft", "version": "2.2.0", "feed": 1 }
```

`version` is the launcher's version. `feed` goes up only if a message changes in a way that would break an extension.

### `status`, when you connect and whenever a connection changes

```json
{
  "type": "status",
  "twitch":  { "connected": true,  "user": "puirkle", "state": "live" },
  "youtube": { "connected": false, "user": null,      "state": "off" },
  "tiktok":  { "connected": true,  "user": "puirkle", "state": "connecting" }
}
```

`commands` says whether ResinCraft lets extensions send commands right now. `state` is `off`, `connecting`, `live`, `waiting` (not live right now), `quota` (YouTube: today's chat checks are used up) or `error`.

### `event`, one per thing that happens

```json
{
  "type": "event",
  "id": "8f2c…",
  "platform": "twitch",
  "kind": "bits",
  "user": "Alex",
  "text": "Cheer100 nice build",
  "amount": "100",
  "count": 100,
  "at": 1797440000000
}
```

| Field | Always | What it is |
|---|---|---|
| `id` | yes | The platform's id for the event. The feed never sends the same one twice. |
| `platform` | yes | `twitch`, `youtube` or `tiktok` |
| `kind` | yes | See the table below |
| `user` | yes | The name the viewer shows. Empty for an anonymous gift. |
| `at` | yes | When, in Unix milliseconds |
| `text` | | A chat message, or the message sent with an alert |
| `amount` | | As the platform shows it: `"$5.00"`, `"100"` (bits), `"Rose"` (a TikTok gift's name) |
| `count` | | Bits, gifted subs, raiders, TikTok gifts in a combo, TikTok likes in this batch |
| `months` | | A resub's or a member milestone's months |
| `tier` | | Twitch: `"1"`, `"2"`, `"3"`, `"prime"`. YouTube: the membership level's name |
| `badges` | | Any of `broadcaster`, `moderator`, `vip`, `subscriber`, `member` |
| `color` | | The viewer's name colour in chat, like `"#1E90FF"` |
| `handle` | | TikTok: the viewer's @name (without the @) |
| `coins` | | TikTok gifts: one gift's value in coins (multiply by `count`) |
| `backlog` | | `true` for chat from before you connected (YouTube's first page) |
| `test` | | `true` for events from **Send test events** |

Fields that don't apply are left out, so check before you use them.

### Kinds

| `kind` | Twitch | YouTube | TikTok |
|---|---|---|---|
| `chat` | ✓ | ✓ | ✓ |
| `follow` | ✓ with Twitch sign-in | | ✓ |
| `sub` | ✓ | | ✓ |
| `resub` | ✓ (`months`) | | |
| `giftsub` | ✓ (`count`) | ✓ gifted memberships (`count`) | |
| `bits` | ✓ (`count`) | | |
| `raid` | ✓ (`count` raiders) | | |
| `member` | | ✓ new member (`tier`) | |
| `milestone` | | ✓ (`months`) | |
| `superchat` | | ✓ (`amount`, `text`) | |
| `supersticker` | | ✓ (`amount`) | |
| `gift` | | | ✓ (`amount` = name, `count`, `coins`) |
| `like` | | | ✓ (`count`) |
| `share` | | | ✓ |
| `join` | | | ✓ a viewer came in |
| `points` | ✓ with sign-in: a channel point reward (`amount` = title, `count` = cost, `text` = what the viewer typed) | | |
| `hypetrain` | ✓ with sign-in: a hype train started (`count` = level) | | |
| `hypetrainend` | ✓ with sign-in: it ended (`count` = level reached) | | |
| `poll` | ✓ with sign-in: a poll started (`amount` = title) | | |
| `prediction` | ✓ with sign-in: a prediction started (`amount` = title) | | |
| `charity` | ✓ with sign-in: a donation (`amount` like `100.00 USD`, `text` = charity) | | |
| `shoutout` | ✓ with sign-in: another channel shouted you out (`count` = their viewers) | | |

Twitch chat, subs, gifted subs, bits and raids come from the channel name you typed, with no Twitch sign-in. Follows
and the kinds marked "with sign-in" need the streamer to sign in with Twitch in Settings → Streaming. New kinds
may be added later: skip a `kind` you don't know rather than failing.

### `targets`, when you connect and when you ask

```json
{
  "type": "targets",
  "commands": true,
  "targets": [
    { "id": "game", "name": "", "running": true, "player": "Puirkle" },
    { "id": "server:3f2a…", "name": "Survival SMP", "running": false, "player": "" }
  ]
}
```

Where commands can go. `player` is the account the running game plays with.

## Sending commands

Turn on **Let extensions run commands** too (Settings → Streaming → Extensions). It's off by default. Then send:

```json
{ "type": "command", "id": "any-id-you-pick", "command": "summon zombie ~ ~1 ~", "target": "game", "player": "Puirkle" }
```

- `target`: `"game"` for the game you play from ResinCraft, or a server's `id` from `targets`.
  - `"game"` works on Fabric 1.20+, Forge 1.19+, NeoForge 1.21+ and 26.x, in a world of your own (singleplayer, or
    one opened to LAN). Start the game after turning the switch on, so ResinCraft can add what it needs.
- `player` (optional): the command runs as that player, where they stand, so `@s` and `~` mean them. Leave it out to
  run as the server console.
- `{"type": "targets"}` asks for the targets again, for example after you start a server.

ResinCraft answers each command:

```json
{ "type": "result", "id": "any-id-you-pick", "ok": false, "error": "no-world" }
```

| `error` | Means |
|---|---|
| `commands-off` | "Let extensions run commands" is off |
| `never-allowed` | A command ResinCraft never runs: op, deop, stop, ban, kick, whitelist, reload, datapack and other server commands (also inside `execute … run`) |
| `bad-command` | Empty, over 1000 characters, or more than one line |
| `bad-player` | `player` isn't a Minecraft name |
| `rate-limit` | Over 120 commands a minute from all extensions together |
| `no-game` | No game is running from ResinCraft |
| `no-world` | The game isn't in a world of its own |
| `server-off` | That server isn't running |
| `no-target` | `target` isn't `game` or a server |

Viewer names and messages can contain anything. Clean them before you put them in a command (Resin Stream Actions
keeps letters, digits, `_` and spaces in names, and takes out quotes, backslashes and brackets from text).

## Examples

Each one prints every event and does something on a gift. Replace `ADDRESS` with the address you copied.

### Python

`pip install websockets`

```python
import asyncio, json, websockets

ADDRESS = "ws://127.0.0.1:47621/events?key=..."

async def main():
    while True:
        try:
            async with websockets.connect(ADDRESS) as ws:
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg["type"] != "event":
                        continue
                    print(msg["platform"], msg["kind"], msg.get("user"), msg.get("text") or msg.get("amount") or "")
                    if msg["kind"] in ("gift", "bits", "superchat"):
                        print("  -> do your action here")
        except (OSError, websockets.ConnectionClosed):
            await asyncio.sleep(3)  # ResinCraft closed or the feed is off: try again

asyncio.run(main())
```

Make it an .exe with `pip install pyinstaller` then `pyinstaller --onefile yourfile.py`.

### Node.js (22 or newer, nothing to install)

```js
const ADDRESS = 'ws://127.0.0.1:47621/events?key=...'

function connect() {
  const ws = new WebSocket(ADDRESS)
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg.type !== 'event') return
    console.log(msg.platform, msg.kind, msg.user, msg.text ?? msg.amount ?? '')
    if (msg.kind === 'gift' || msg.kind === 'bits' || msg.kind === 'superchat') {
      // do your action here
    }
  }
  ws.onclose = () => setTimeout(connect, 3000)
}
connect()
```

### C# (.NET 8)

```csharp
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

const string Address = "ws://127.0.0.1:47621/events?key=...";

while (true)
{
    try
    {
        using var ws = new ClientWebSocket();
        await ws.ConnectAsync(new Uri(Address), CancellationToken.None);
        var buffer = new byte[64 * 1024];
        while (ws.State == WebSocketState.Open)
        {
            using var message = new MemoryStream();
            WebSocketReceiveResult r;
            do
            {
                r = await ws.ReceiveAsync(buffer, CancellationToken.None);
                message.Write(buffer, 0, r.Count);
            } while (!r.EndOfMessage);
            if (r.MessageType == WebSocketMessageType.Close) break;

            using var doc = JsonDocument.Parse(message.ToArray());
            var msg = doc.RootElement;
            if (msg.GetProperty("type").GetString() != "event") continue;
            var kind = msg.GetProperty("kind").GetString();
            Console.WriteLine($"{msg.GetProperty("platform")} {kind} {msg.GetProperty("user")}");
            if (kind is "gift" or "bits" or "superchat")
            {
                // do your action here
            }
        }
    }
    catch (WebSocketException) { }
    await Task.Delay(3000); // ResinCraft closed or the feed is off: try again
}
```

`dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true` makes one .exe.

## Keep viewers from wrecking a world

Commands that can harm a world (`/kill @e`, `/fill` over big areas, `/clear`) shouldn't be something viewers can set
off. Keep a short list of commands your extension may send, the way Resin Stream Actions does.
