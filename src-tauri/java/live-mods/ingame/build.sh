#!/bin/sh
# Builds the mods examples/check_livemods.rs drops into a running Minecraft 1.21.1 (Fabric), into $OUT (default ./out):
#   livetest-1.0.0.jar, livetest-1.0.1.jar (bigger: the "updated" mod) and livetest2-1.0.0.jar (another id and package).
# Each prints "LIVETEST tick N" (LIVETEST2 …) every 40 client ticks. Usage: build.sh <fabric-api for 1.21.1> <fabric-loader jar>
# Needs a JDK 21 (javac, jar) on PATH.
set -e
api="$1"; loader="$2"
cd "$(dirname "$0")"
OUT="${OUT:-out}"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) S=';' ;; *) S=':' ;; esac
rm -rf work && mkdir -p work/lib work/stub "$OUT"
# Fabric API's own jars sit inside it: the events and their base.
(cd work/lib && jar xf "$api" $(jar tf "$api" | grep -E 'META-INF/jars/fabric-(api-base|lifecycle-events-v1)-'))
CP="$(ls work/lib/META-INF/jars/*.jar | tr '\n' "$S")$loader${S}work/stub"
javac --release 21 -d work/stub stub/net/minecraft/class_310.java
build() { # build <package> <id> <version> <jar> [padding]
  rm -rf work/src work/cls work/pkg && mkdir -p work/src/$1 work/cls work/pkg
  for f in src/livetest/*.java; do
    sed -e "s/package livetest;/package $1;/" -e "s/LIVETEST/$(echo "$1" | tr a-z A-Z)/g" "$f" > work/src/$1/$(basename "$f")
  done
  javac --release 21 -cp "$CP" -d work/cls work/src/$1/*.java
  cp -r work/cls/* work/pkg/
  printf '{ "schemaVersion": 1, "id": "%s", "version": "%s", "environment": "*",\n  "entrypoints": { "main": ["%s.LiveTest"], "client": ["%s.LiveTest"] },\n  "depends": { "fabricloader": "*", "fabric-lifecycle-events-v1": "*" } }\n' "$2" "$3" "$1" "$1" > work/pkg/fabric.mod.json
  [ -n "$5" ] && head -c 4000 /dev/urandom > work/pkg/padding.bin
  rm -f "$OUT/$4" && jar --create --file "$OUT/$4" -C work/pkg .
}
build livetest livetest 1.0.0 livetest-1.0.0.jar
build livetest livetest 1.0.1 livetest-1.0.1.jar pad
build livetest2 livetest2 1.0.0 livetest2-1.0.0.jar
rm -rf work
ls -l "$OUT"
