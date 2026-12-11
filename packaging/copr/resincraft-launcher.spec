# ResinCraft Launcher for Fedora and other rpm distributions, built on COPR from the release's .rpm: the program as
# released is unpacked and packed again, nothing is compiled. COPR fetches both Sources (the x86_64 and aarch64
# release .rpm) when it makes the SRPM; each arch's build uses its own.
# packaging/fill-release.sh <version> sets Version and adds the changelog entry.
%global debug_package %{nil}
%global __strip /bin/true
%global _build_id_links none
%global release_url https://github.com/ResinCoreAI/ResinCraft-Launcher/releases/download/v%{version}

Name:           resincraft-launcher
Version:        2.1.2
Release:        1%{?dist}
Summary:        A modern Minecraft: Java Edition launcher
License:        AGPL-3.0-only
URL:            https://rscraft.resincore.tech
Source0:        %{release_url}/ResinCraft.Launcher_%{version}_amd64_linux.rpm
Source1:        %{release_url}/ResinCraft.Launcher_%{version}_arm64_linux.rpm
ExclusiveArch:  x86_64 aarch64
BuildRequires:  cpio
Requires:       webkit2gtk4.1
Requires:       gtk3
Requires:       hicolor-icon-theme

%description
ResinCraft Launcher is a free, open-source launcher for Minecraft: Java Edition: separate instances for every
Minecraft version and modpack, mods from Modrinth, CurseForge, FTB, ATLauncher and Technic, and Java handled for you.

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

%prep
%setup -q -c -T
%ifarch x86_64
rpm2cpio %{SOURCE0} | cpio -idm --quiet
%endif
%ifarch aarch64
rpm2cpio %{SOURCE1} | cpio -idm --quiet
%endif

%build
# Nothing to build: the release .rpm already holds the program.

%install
mkdir -p %{buildroot}
cp -a usr %{buildroot}/
chmod 755 %{buildroot}%{_bindir}/resincraft
(cd %{buildroot} && find . \( -type f -o -type l \) | sed 's|^\.||; s|.*|"&"|') > %{_builddir}/files.list

%files -f %{_builddir}/files.list

%changelog
* Wed Dec 03 2026 Puirkle <100525881+Puirkle@users.noreply.github.com> - 2.1.2-1
- ResinCraft Launcher 2.1.2: https://github.com/ResinCoreAI/ResinCraft-Launcher/releases/tag/v2.1.2
