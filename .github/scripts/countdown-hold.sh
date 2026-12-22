#!/usr/bin/env bash
# Should a publish wait for the year-end countdown to be over? From December 30
# to January 1 at 2:00 (number one starts at midnight and plays to its end), in
# the room's time zone: the same days firetable-hostbot's scripts/auto-update.sh
# holds the bot's updates, so nothing changes under the one night a year that
# can't be run again. deploy.yml asks, before anything else.
#
#   countdown-hold.sh        prints "true" or "false"
#
# COUNTDOWN_TZ  the room's time zone, when it isn't America/Detroit (as the bot's)
# HOLD_TIME     seconds since 1970, in place of the clock (to try it)
set -euo pipefail
zone="${COUNTDOWN_TZ:-America/Detroit}"
# a name the system doesn't know would quietly mean UTC
[ -f "/usr/share/zoneinfo/$zone" ] || zone=America/Detroit
case "$(TZ="$zone" date -d "@${HOLD_TIME:-$(date +%s)}" +%m%d%H)" in
  1230*|1231*|010100|010101) echo true ;;
  *) echo false ;;
esac
