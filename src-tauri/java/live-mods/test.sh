#!/bin/sh
# Checks the agent's take/restore against Fabric API's real event classes, with a stand-in for Minecraft's
# Identifier. Usage: test.sh path/to/fabric-api-x.y.z.jar "guava.jar;slf4j-api.jar" (any recent ones, joined with the
# class path separator; Fabric API's events use them, and Minecraft brings them).
set -e
cd "$(dirname "$0")"
api="$1"
libs="$2"
# Windows' Java wants ; between class path entries and a Windows path for the jar.
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) S=';'; here="$(pwd -W)" ;; *) S=':'; here="$(pwd)" ;; esac
rm -rf testout && mkdir -p testout/base testout/cls testout/mod
(cd testout && jar xf "$api" $(jar tf "$api" | grep 'META-INF/jars/fabric-api-base-') && cd base && jar xf ../META-INF/jars/fabric-api-base-*.jar)
javac --release 17 -d testout/cls test/net/minecraft/resources/Identifier.java
javac --release 17 -cp "testout/base${S}testout/cls" -d testout/mod test/livetest/Listener.java
(cd testout && jar cf mod.jar -C mod .)
javac --release 17 -cp "testout/base${S}testout/cls" -d testout/cls src/net/resincraft/livemods/Agent.java test/net/resincraft/livemods/AgentTest.java
java -cp "testout/base${S}testout/cls${S}testout/mod.jar${S}$libs" net.resincraft.livemods.AgentTest "$here/testout/mod.jar"
rm -rf testout
