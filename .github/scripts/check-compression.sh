#!/usr/bin/env bash
# Is the site sent compressed? In December 2026 the web host stopped doing it by
# itself, unnoticed, and a first visit downloaded three times what it should.
# .htaccess asks for it now (mod_deflate); this looks at what comes back.
#
#   check-compression.sh https://www.example.com/
#
# Fails when a page, script or stylesheet comes back whole. The host's firewall
# refuses GitHub's machines now and then: no answer after a few tries is only a
# warning.
set -uo pipefail
site="${1%/}"
whole=0 silent=0
for path in / /js/chat.js /css/looks.css /js/emoji-map.json /countdown/; do
  got=""
  for try in 1 2 3; do
    # one line: the status, and what the body was packed with
    got=$(curl -sL --max-redirs 5 -m 20 -o /dev/null -H "Accept-Encoding: gzip" \
      -w '%{http_code} %header{content-encoding} %{size_download}' "$site$path?check=$RANDOM") && [ "${got%% *}" = 200 ] && break
    got=""
    sleep $((try * 3))
  done
  if [ -z "$got" ]; then
    echo "::warning::$path didn't answer, so whether it's compressed wasn't checked."
    silent=$((silent + 1))
    continue
  fi
  read -r _ encoding size <<< "$got"
  # with no encoding the header is empty, and the size is the second word
  if [ -z "${size:-}" ]; then
    echo "::error::$path is sent whole ($encoding bytes). Is mod_deflate still on for the types .htaccess lists?"
    whole=$((whole + 1))
  else
    echo "$path: $encoding, $size bytes"
  fi
done
[ "$whole" -eq 0 ]
