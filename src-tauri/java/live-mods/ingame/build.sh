#!/bin/sh
# Builds the mods examples/check_livemods.rs drops into a running Minecraft 1.21.1 (Fabric), into $OUT (default ./out):
#   livetest-1.0.0.jar; livetest-1.0.1.jar, its update that only changes a method body (it prints "tick2"), so it can be
#   swapped live; livetest-1.0.2.jar, which adds a field, so it can't; livetest2-1.0.0.jar (another id and package);
#   livetest3-1.0.0.jar, whose listener throws from its 100th tick on (the crash guard's case); with a third argument
#   (Fabric's sponge-mixin jar), livemixin-1.0.0.jar, a mod with a mixin into MinecraftClient (live mixin mods).
# Each prints "LIVETEST tick N" (LIVETEST2 …) every 40 client ticks.
# Usage: build.sh <fabric-api for 1.21.1> <fabric-loader jar> [sponge-mixin jar]
# Needs a JDK 21 (javac, jar) on PATH.
set -e
api="$1"; loader="$2"; mixin="$3"
cd "$(dirname "$0")"
OUT="${OUT:-out}"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) S=';' ;; *) S=':' ;; esac
rm -rf work && mkdir -p work/lib work/stub "$OUT"
# Fabric API's own jars sit inside it: the events and their base.
(cd work/lib && jar xf "$api" $(jar tf "$api" | grep -E 'META-INF/jars/fabric-(api-base|lifecycle-events-v1)-'))
CP="$(ls work/lib/META-INF/jars/*.jar | tr '\n' "$S")$loader${S}work/stub"
javac --release 21 -d work/stub stub/net/minecraft/class_310.java
build() { # build <package> <id> <version> <jar> [v2|shape|boom]
  rm -rf work/src work/cls work/pkg && mkdir -p work/src/$1 work/cls work/pkg
  for f in src/livetest/*.java; do
    sed -e "s/package livetest;/package $1;/" -e "s/LIVETEST/$(echo "$1" | tr a-z A-Z)/g" "$f" > work/src/$1/$(basename "$f")
  done
  t=work/src/$1/Ticker.java
  case "$5" in
    v2) sed -i 's/ tick " + ticks/ tick2 " + ticks/' "$t" ;;
    shape) sed -i 's/private int ticks;/private int ticks; private long added;/' "$t" ;;
    boom) sed -i 's/if (++ticks % 40 == 0)/if (++ticks >= 100) throw new IllegalStateException("livetest boom"); if (ticks % 40 == 0)/' "$t" ;;
  esac
  grep -q "tick2\|added\|boom" "$t" || [ -z "$5" ] || { echo "variant $5 not applied" >&2; exit 1; }
  javac --release 21 -cp "$CP" -d work/cls work/src/$1/*.java
  cp -r work/cls/* work/pkg/
  printf '{ "schemaVersion": 1, "id": "%s", "version": "%s", "environment": "*",\n  "entrypoints": { "main": ["%s.LiveTest"], "client": ["%s.LiveTest"] },\n  "depends": { "fabricloader": "*", "fabric-lifecycle-events-v1": "*" } }\n' "$2" "$3" "$1" "$1" > work/pkg/fabric.mod.json
  rm -f "$OUT/$4" && jar --create --file "$OUT/$4" -C work/pkg .
}
build livetest livetest 1.0.0 livetest-1.0.0.jar
build livetest livetest 1.0.1 livetest-1.0.1.jar v2
build livetest livetest 1.0.2 livetest-1.0.2.jar shape
build livetest2 livetest2 1.0.0 livetest2-1.0.0.jar
build livetest3 livetest3 1.0.0 livetest3-1.0.0.jar boom
if [ -n "$mixin" ]; then
  rm -rf work/cls work/pkg && mkdir -p work/cls work/pkg
  javac --release 21 -cp "$mixin" -d work/cls mixin/livemixin/mixin/TickMixin.java
  cp -r work/cls/* work/pkg/ && cp mixin/livemixin.mixins.json work/pkg/
  printf '{ "schemaVersion": 1, "id": "livemixin", "version": "1.0.0", "environment": "client",\n  "mixins": ["livemixin.mixins.json"],\n  "depends": { "fabricloader": "*" } }\n' > work/pkg/fabric.mod.json
  rm -f "$OUT/livemixin-1.0.0.jar" && jar --create --file "$OUT/livemixin-1.0.0.jar" -C work/pkg .
fi
rm -rf work
ls -l "$OUT"
