#!/usr/bin/env bash
# Writes the GitHub release description to stdout.
# Usage: release-notes.sh <tag> <repo owner/name> <folder with the built files>
set -euo pipefail

tag="$1"
repo="$2"
dist="$3"
version="${tag#v}"
base="https://github.com/${repo}/releases/download/${tag}"
exe="Shelf-${version}-Windows-x64.exe"
deb="Shelf-${version}-Linux-x64.deb"
rpm="Shelf-${version}-Linux-x64.rpm"
appimage="Shelf-${version}-x86_64.AppImage"
# SIGNED=true when the Windows build was code-signed (set by the release workflow).
if [ "${SIGNPATH_ENABLED:-false}" = "true" ]; then
  smartscreen="2. The installer is signed by **SignPath Foundation**. Check **Properties → Digital Signatures** to verify the publisher."
elif [ "${SIGNED:-false}" = "true" ]; then
  smartscreen="2. The installer is signed. On a new release Windows may still show **\"Windows protected your PC\"** until
   the download has built up reputation: click **More info → Run anyway**."
else
  smartscreen="2. The installer is not code-signed yet. If Windows shows **\"Windows protected your PC\"**, click
   **More info → Run anyway**."
fi

size() { # human-readable size of a built file, e.g. "142 MB"
  if [ -f "$dist/$1" ]; then echo "$(( $(stat -c %s "$dist/$1") / 1048576 )) MB"; else echo "—"; fi
}

# The section of SHELF/CHANGELOG.md for this version (without leading/trailing blank lines).
notes=$(tr -d '\r' < SHELF/CHANGELOG.md \
  | awk -v v="## $version" '$0==v {on=1; next} /^## / {if (on) exit} on' \
  | sed -e '/./,$!d' | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')

cat <<EOF
<p align="center"><b>A private, local-first library and reader for your documents.</b><br/>No account · No cloud · No telemetry</p>

## Downloads

| Platform | File | Size |
| --- | --- | --- |
| **Windows** 10 / 11 (64-bit) | **[${exe}](${base}/${exe})** | $(size "$exe") |
| **Linux** Debian / Ubuntu / Mint (64-bit) | **[${deb}](${base}/${deb})** | $(size "$deb") |
| **Linux** Fedora / openSUSE / RHEL (64-bit) | [${rpm}](${base}/${rpm}) | $(size "$rpm") |
| **Linux** any distribution, no install (64-bit) | [${appimage}](${base}/${appimage}) | $(size "$appimage") |

[Code signing policy](https://github.com/${repo}/blob/main/CODE_SIGNING.md)

<details>
<summary><b>How to install on Windows</b></summary>

1. Download **${exe}** and run it.
${smartscreen}

The installer creates a desktop shortcut and registers Shelf as an **Open with** option for supported files.
Shelf registers its \`shelf-link:\` handler when it starts. Remove Shelf from **Settings → Apps**.

</details>

<details>
<summary><b>How to install on Linux</b></summary>

**Debian, Ubuntu, Mint (recommended):** download **${deb}**, then in a terminal in the same folder:

\`\`\`bash
sudo apt install ./${deb}
\`\`\`

**Fedora, openSUSE:** download **${rpm}**, then \`sudo dnf install ./${rpm}\` (or \`sudo zypper install ./${rpm}\`).

Start Shelf from your applications menu, or run \`shelf\`. These copies tell you when a new version is out
(*Settings → Updates*) and link to its download.

**AppImage:** download **${appimage}**, make it executable (\`chmod +x ${appimage}\`) and run it. It updates
itself from *Settings → Updates*. It has no menu entry and does not open files from your file manager. On
Ubuntu 24.04 and later it runs without Chromium's extra sandbox (the system does not allow it for AppImages); use
the .deb for that.

</details>

## What's new in ${version}

EOF

if [ -n "$notes" ]; then
  echo "<details>"
  echo "<summary><b>Show all changes</b></summary>"
  echo
  echo "$notes"
  echo
  echo "</details>"
else
  echo "See the [changelog](https://github.com/${repo}/blob/main/SHELF/CHANGELOG.md)."
fi

echo
echo "<details>"
echo "<summary>SHA-256 checksums</summary>"
echo
echo '```'
(cd "$dist" && sha256sum -- *.exe *.deb *.rpm *.AppImage)
echo '```'
echo
echo "</details>"
