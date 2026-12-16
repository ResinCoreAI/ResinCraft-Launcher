#!/bin/sh
# Rebuilds lan-offline.jar, which the launcher embeds (friends/offline.rs). Needs a JDK 25 or newer on PATH: the agent
# itself is Java 8 (every game loads it), Skins.java is Java 24+ (only loaded there).
set -e
cd "$(dirname "$0")"
rm -rf out
javac --release 8 -d out src/net/resincraft/lanoffline/Agent.java
javac --release 24 -d out src/net/resincraft/lanoffline/Skins.java
jar cfm lan-offline.jar MANIFEST.MF -C out .
rm -rf out
