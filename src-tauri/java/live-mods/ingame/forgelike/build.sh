#!/bin/sh
# Builds crashtest-neoforge.jar (NeoForge 1.21.1) and crashtest-forge.jar (Forge 1.20.1) into $OUT (default ./out):
# a mod whose client tick listener throws after about 5 seconds, the crash guard's case (check_liveassets with
# RESIN_TEST_GUARD=1). Compiled against stubs of the few loader classes it names. Needs a JDK 17+ (javac, jar).
set -e
cd "$(dirname "$0")"
OUT="${OUT:-out}"
mkdir -p "$OUT"
build() { # build <dir> <release> <toml name> <loader range> <jar>
  rm -rf work && mkdir -p work/stub work/cls work/pkg/META-INF
  javac --release "$2" -d work/stub $(find "$1/stub" -name '*.java')
  javac --release "$2" -cp work/stub -d work/cls "$1"/src/crashtest/*.java
  cp -r work/cls/* work/pkg/
  printf 'modLoader="javafml"\nloaderVersion="%s"\nlicense="MIT"\n\n[[mods]]\nmodId="crashtest"\nversion="1.0.0"\ndisplayName="Crash Test"\n' "$4" > "work/pkg/META-INF/$3"
  rm -f "$OUT/$5" && jar --create --file "$OUT/$5" -C work/pkg .
}
build neo 21 neoforge.mods.toml "[1,)" crashtest-neoforge.jar
build forge 17 mods.toml "[47,)" crashtest-forge.jar
rm -rf work
ls -l "$OUT"
