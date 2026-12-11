# Packages made from a release

`release.yml` builds the downloads on GitHub. The folders here turn a published release's files into packages for
stores and package managers. Nothing is compiled again: each package unpacks the released program.

| Folder | What | Made from |
|---|---|---|
| `flatpak/` | Flatpak `ai.resincore.resincraft` (manifest, `.desktop`, AppStream metainfo) | the release `.deb`, x86_64 and aarch64 |
| `aur/` | AUR package `resincraft-launcher-bin` (`PKGBUILD`, `.SRCINFO`) | the release `.deb`, x86_64 and aarch64 |
| `copr/` | COPR / Fedora `resincraft-launcher` (`.spec`) | the release `.rpm`, x86_64 and aarch64 |
| `winget/` | winget `ResinCore.ResinCraftLauncher` manifests | the release `.exe` / `.msi` (x64), `.exe` (arm64) |

## After publishing a release

```sh
packaging/fill-release.sh 2.1.3
```

This sets the version and sha256 sums everywhere (from GitHub's asset digests, so nothing is downloaded), rewrites
`aur/.SRCINFO`, adds the release to the Flatpak metainfo and the COPR changelog, and writes
`winget/manifests/…/2.1.3/`. Then:

- **AUR**: copy `aur/PKGBUILD` and `aur/.SRCINFO` into the `resincraft-launcher-bin` AUR git repository and push.
- **Flatpak**: `flatpak-builder --user --install --force-clean build-dir packaging/flatpak/ai.resincore.resincraft.yml`
  to try it; for Flathub, the manifest and the two files next to it go to the app's Flathub repository.
- **COPR**: a new build of the `resincraft-launcher` project from `copr/resincraft-launcher.spec` (upload the spec, or
  point an SCM build at it). The `.rpm` starts with the first release built after rpm was added, so the script skips
  COPR for older releases.
- **winget**: submit `winget/manifests/r/ResinCore/ResinCraftLauncher/<version>/` to microsoft/winget-pkgs
  (`wingetcreate submit` or a pull request). The arm64 entry is only written when the release has an
  `_arm64_windows.exe`; older releases have x64 only.

Inside a Flatpak the launcher's own updater stays off (it checks `FLATPAK_ID`): `flatpak update` updates it. The AUR,
COPR and winget copies are updated by their package managers, but the in-app updater doesn't know that yet: an AUR
copy is the `.deb`'s program, so it would offer the `.deb` (which Arch can't install), and a COPR copy would install
the `.rpm` with `rpm -U` behind dnf's back. Turning the updater off for those is still to do.
