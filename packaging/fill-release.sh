#!/usr/bin/env bash
# Points the packages in packaging/ at a published release: AUR (PKGBUILD + .SRCINFO), Flatpak (manifest URLs, sha256
# sums, metainfo release), COPR (.spec Version and changelog) and winget (a new manifests/…/<version>/ folder).
#   packaging/fill-release.sh 2.1.3
# Needs gh, signed in (its --jq does the JSON). Nothing is downloaded: the sha256 sums come from GitHub's asset digests. A package
# whose files the release doesn't have (no .rpm before the first release that built one, no ARM64 Windows .exe) is
# skipped or left without that entry, with a note.
set -euo pipefail
cd "$(dirname "$0")"

version=${1:?usage: fill-release.sh <version, e.g. 2.1.3>}
version=${version#v}
repo=ResinCoreAI/ResinCraft-Launcher
base="https://github.com/$repo/releases/download/v$version"
stem="ResinCraft.Launcher_${version}"

command -v gh > /dev/null || { echo "Needs the GitHub CLI (gh)." >&2; exit 1; }
# Drafts aren't served at their tag, so this also stops on a release that isn't published yet.
published=$(gh api "repos/$repo/releases/tags/v$version" --jq 'if .draft then "" else .published_at end')
[ -n "$published" ] || { echo "v$version isn't a published release." >&2; exit 1; }
day=${published%%T*}
# One line per file: <name> <sha256 hex>.
assets=$(gh api "repos/$repo/releases/tags/v$version" --jq '.assets[] | "\(.name) \(.digest // "" | sub("^sha256:"; ""))"')

# sha <file name>: its sha256 (lower-case hex), or nothing when the release doesn't have it.
sha() { awk -v n="$1" '$1 == n { print $2 }' <<<"$assets"; }
need() { local s; s=$(sha "$1"); [ -n "$s" ] || { echo "v$version has no $1." >&2; exit 1; }; printf '%s' "$s"; }

deb_amd64=$(need "${stem}_amd64_linux.deb")
deb_arm64=$(need "${stem}_arm64_linux.deb")

# --- AUR ---------------------------------------------------------------------------------------------------------
sed -i -e "s/^pkgver=.*/pkgver=$version/" -e "s/^pkgrel=.*/pkgrel=1/" \
  -e "s/^sha256sums_x86_64=.*/sha256sums_x86_64=('$deb_amd64')/" \
  -e "s/^sha256sums_aarch64=.*/sha256sums_aarch64=('$deb_arm64')/" aur/PKGBUILD
# .SRCINFO is what the AUR reads; makepkg --printsrcinfo would write the same, but this also works off Arch.
pkgdesc=$(sed -n "s/^pkgdesc='\(.*\)'$/\1/p" aur/PKGBUILD)
cat > aur/.SRCINFO <<EOF
pkgbase = resincraft-launcher-bin
	pkgdesc = $pkgdesc
	pkgver = $version
	pkgrel = 1
	url = https://rscraft.resincore.tech
	arch = x86_64
	arch = aarch64
	license = AGPL-3.0-only
	depends = webkit2gtk-4.1
	depends = gtk3
	depends = hicolor-icon-theme
	optdepends = libayatana-appindicator: tray icon
	provides = resincraft-launcher
	conflicts = resincraft-launcher
	options = !strip
	options = !debug
	source_x86_64 = resincraft-launcher-bin-$version-x86_64.deb::$base/${stem}_amd64_linux.deb
	sha256sums_x86_64 = $deb_amd64
	source_aarch64 = resincraft-launcher-bin-$version-aarch64.deb::$base/${stem}_arm64_linux.deb
	sha256sums_aarch64 = $deb_arm64

pkgname = resincraft-launcher-bin
EOF
echo "AUR: $version"

# --- Flatpak -----------------------------------------------------------------------------------------------------
manifest=flatpak/ai.resincore.resincraft.yml
awk -v base="$base" -v stem="$stem" -v amd="$deb_amd64" -v arm="$deb_arm64" '
  /url: .*_amd64_linux\.deb$/ { sub(/url: .*/, "url: " base "/" stem "_amd64_linux.deb"); want = amd }
  /url: .*_arm64_linux\.deb$/ { sub(/url: .*/, "url: " base "/" stem "_arm64_linux.deb"); want = arm }
  /sha256: / && want != "" { sub(/sha256: .*/, "sha256: " want); want = "" }
  { print }' "$manifest" > "$manifest.new" && mv "$manifest.new" "$manifest"
metainfo=flatpak/ai.resincore.resincraft.metainfo.xml
if ! grep -q "<release version=\"$version\"" "$metainfo"; then
  awk -v v="$version" -v d="$day" -v repo="$repo" '
    { print }
    /<releases>/ {
      print "    <release version=\"" v "\" date=\"" d "\">"
      print "      <url type=\"details\">https://github.com/" repo "/releases/tag/v" v "</url>"
      print "    </release>"
    }' "$metainfo" > "$metainfo.new" && mv "$metainfo.new" "$metainfo"
fi
echo "Flatpak: $version"

# --- COPR --------------------------------------------------------------------------------------------------------
spec=copr/resincraft-launcher.spec
if [ -n "$(sha "${stem}_amd64_linux.rpm")" ] && [ -n "$(sha "${stem}_arm64_linux.rpm")" ]; then
  if ! grep -q "^Version: *$version$" "$spec"; then
    stamp=$(LC_ALL=C date -u -d "$published" '+%a %b %d %Y')
    awk -v v="$version" -v stamp="$stamp" -v repo="$repo" '
      /^Version:/ { sub(/[^ ]+$/, v) }
      /^Release:/ { sub(/[0-9]+%/, "1%") }
      { print }
      /^%changelog/ {
        print "* " stamp " Puirkle <100525881+Puirkle@users.noreply.github.com> - " v "-1"
        print "- ResinCraft Launcher " v ": https://github.com/" repo "/releases/tag/v" v
        print ""
      }' "$spec" > "$spec.new" && mv "$spec.new" "$spec"
  fi
  echo "COPR: $version"
else
  echo "COPR: skipped, v$version has no .rpm files (they start with the first release built with rpm)."
fi

# --- winget ------------------------------------------------------------------------------------------------------
root=winget/manifests/r/ResinCore/ResinCraftLauncher
exe=$(need "${stem}_amd64_windows.exe")
msi=$(need "${stem}_amd64_windows.msi")
arm_exe=$(sha "${stem}_arm64_windows.exe")
previous=$(ls "$root" | grep -vx "$version" | sort -V | tail -1)
dir="$root/$version"
mkdir -p "$dir"
upper() { tr '[:lower:]' '[:upper:]' <<<"$1"; }
cat > "$dir/ResinCore.ResinCraftLauncher.yaml" <<EOF
# yaml-language-server: \$schema=https://aka.ms/winget-manifest.version.1.12.0.schema.json

PackageIdentifier: ResinCore.ResinCraftLauncher
PackageVersion: $version
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.12.0
EOF
{
  cat <<EOF
# yaml-language-server: \$schema=https://aka.ms/winget-manifest.installer.1.12.0.schema.json

PackageIdentifier: ResinCore.ResinCraftLauncher
PackageVersion: $version
MinimumOSVersion: 10.0.17763.0
ReleaseDate: $day
Dependencies:
  PackageDependencies:
  - PackageIdentifier: Microsoft.EdgeWebView2Runtime
Installers:
- Architecture: x64
  InstallerType: nullsoft
  Scope: user
  InstallerUrl: $base/${stem}_amd64_windows.exe
  InstallerSha256: $(upper "$exe")
  UpgradeBehavior: install
- Architecture: x64
  InstallerType: wix
  Scope: machine
  InstallerUrl: $base/${stem}_amd64_windows.msi
  InstallerSha256: $(upper "$msi")
  UpgradeBehavior: install
EOF
  # ARM64 PCs: the NSIS installer only (no ARM64 .msi). Without it winget gives them the x64 one under emulation.
  if [ -n "$arm_exe" ]; then
    cat <<EOF
- Architecture: arm64
  InstallerType: nullsoft
  Scope: user
  InstallerUrl: $base/${stem}_arm64_windows.exe
  InstallerSha256: $(upper "$arm_exe")
  UpgradeBehavior: install
EOF
  fi
  printf 'ManifestType: installer\nManifestVersion: 1.12.0\n'
} > "$dir/ResinCore.ResinCraftLauncher.installer.yaml"
if [ -n "$previous" ] && [ "$previous" != "$version" ]; then
  sed -e "s/^PackageVersion: .*/PackageVersion: $version/" \
    -e "s|^ReleaseNotesUrl: .*|ReleaseNotesUrl: https://github.com/$repo/releases/tag/v$version|" \
    "$root/$previous/ResinCore.ResinCraftLauncher.locale.en-US.yaml" > "$dir/ResinCore.ResinCraftLauncher.locale.en-US.yaml"
fi
[ -f "$dir/ResinCore.ResinCraftLauncher.locale.en-US.yaml" ] || { echo "winget: no locale manifest to copy into $dir." >&2; exit 1; }
if [ -n "$arm_exe" ]; then echo "winget: $version (x64 + arm64)"; else echo "winget: $version (x64 only: v$version has no ARM64 .exe)"; fi
