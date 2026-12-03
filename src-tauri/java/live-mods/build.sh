#!/bin/sh
# Rebuilds live-mods.jar, which the launcher embeds (game/livemods.rs). Needs a JDK 17 or newer on PATH.
# test.sh checks it against Fabric API's real event classes first.
set -e
cd "$(dirname "$0")"
rm -rf out
javac --release 17 -d out src/net/resincraft/livemods/Agent.java
jar cfm live-mods.jar MANIFEST.MF -C out .
rm -rf out
