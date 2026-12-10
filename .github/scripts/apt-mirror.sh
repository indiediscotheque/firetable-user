#!/bin/bash
# Make sure apt can reach an Ubuntu package mirror. GitHub's machines use
# Ubuntu's usual servers; when those don't answer (it happened on 11 Nov 2026),
# this switches to another official mirror so installs still work.
#   .github/scripts/apt-mirror.sh
set -u
codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
# Works: the update fails nowhere, and an Ubuntu archive is among what it read.
# Some of GitHub's machines (ubuntu-26.04, 10 Dec 2026) come with no Ubuntu source at
# all, only Microsoft's: the update "works" and then the browser's fonts aren't found.
works() {
  local out
  out=$(sudo apt-get update 2>&1)
  ! grep -qE "Failed to fetch|Temporary failure resolving|Could not resolve|Unable to connect|Could not connect" <<<"$out" &&
    ubuntuIn "$out"
}
ubuntuIn() { grep -qE "^(Hit|Get):[0-9]+ https?://[^ ]*(ubuntu\.com|mirrors\.edge\.kernel\.org)" <<<"$1"; }
# A third-party source the machine comes with (Microsoft's, on 27 Nov 2026: 403,
# "no longer signed") fails every update whichever Ubuntu mirror answers. Nothing here installs
# from them, so a failing one is set aside.
offThirdParty() {
  local host f
  for host in $(sudo apt-get update 2>&1 | grep -E "^(E|Err):" | grep -oE "https?://[^/ ']+" | sed -E 's|.*://||' | sort -u); do
    case "$host" in *ubuntu.com|mirrors.edge.kernel.org) continue ;; esac
    sudo mkdir -p /etc/apt/sources-off
    for f in $(grep -lF "$host" /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources 2>/dev/null); do
      echo "apt: setting aside $f ($host doesn't answer)"
      sudo mv "$f" /etc/apt/sources-off/
    done
  done
}
offThirdParty
if works; then echo "apt: Ubuntu's usual servers answer"; exit 0; fi
echo "apt: no Ubuntu package server answered (or the machine has none set up); trying the official mirrors"
for m in http://azure.archive.ubuntu.com/ubuntu http://archive.ubuntu.com/ubuntu http://us.archive.ubuntu.com/ubuntu http://mirrors.edge.kernel.org/ubuntu; do
  sudo mkdir -p /etc/apt/sources-off
  sudo find /etc/apt/sources.list.d -maxdepth 1 -name '*.sources' -exec mv {} /etc/apt/sources-off/ \; 2>/dev/null
  [ -f /etc/apt/sources.list ] && sudo mv /etc/apt/sources.list /etc/apt/sources-off/ 2>/dev/null
  printf 'deb %s %s main restricted universe multiverse\ndeb %s %s-updates main restricted universe multiverse\ndeb %s %s-security main restricted universe multiverse\n' \
    "$m" "$codename" "$m" "$codename" "$m" "$codename" | sudo tee /etc/apt/sources.list.d/mirror.list >/dev/null
  if works; then echo "apt: Ubuntu's usual servers didn't answer; using $m"; exit 0; fi
done
echo "::warning::No Ubuntu package mirror answered"
exit 0
