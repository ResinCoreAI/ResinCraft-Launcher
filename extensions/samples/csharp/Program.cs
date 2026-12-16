// A sample ResinCraft stream extension (.NET 8). Prints every event from ResinCraft's event feed, and shows where to
// do your own action on a gift, bits or a Super Chat. The address: the first argument, else RESIN_FEED, else it asks
// (and keeps it in address.txt).
//
//   dotnet run -- "ws://127.0.0.1:47621/events?key=..."
//   dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true   (one .exe)

using System.Net.WebSockets;
using System.Text.Json;

var saved = Path.Combine(AppContext.BaseDirectory, "address.txt");
var address = args.FirstOrDefault() ?? Environment.GetEnvironmentVariable("RESIN_FEED") ?? (File.Exists(saved) ? File.ReadAllText(saved).Trim() : "");
if (address.Length == 0)
{
    Console.Write("Paste the address from ResinCraft (Settings > Streaming > Extensions > Copy address): ");
    address = (Console.ReadLine() ?? "").Trim();
    File.WriteAllText(saved, address);
}

while (true)
{
    try
    {
        using var ws = new ClientWebSocket();
        await ws.ConnectAsync(new Uri(address), CancellationToken.None);
        Console.WriteLine("Connected to ResinCraft. Waiting for events (Ctrl+C to stop)...");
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
            var e = doc.RootElement;
            if (e.GetProperty("type").GetString() != "event") continue;
            string Text(string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
            var kind = Text("kind");
            var count = e.TryGetProperty("count", out var c) ? $" x{c}" : "";
            var test = e.TryGetProperty("test", out _) ? "[test] " : "";
            var user = Text("user");
            Console.WriteLine($"{test}{Text("platform")} {kind} {(user.Length > 0 ? user : "(anonymous)")}{count} {(Text("text").Length > 0 ? Text("text") : Text("amount"))}");
            if (kind is "gift" or "bits" or "superchat")
            {
                Console.WriteLine("  -> do your action here");
            }
        }
    }
    catch (WebSocketException) { }
    Console.WriteLine("Not connected. Is ResinCraft open with Stream chat and the event feed on? Trying again...");
    await Task.Delay(3000);
}
