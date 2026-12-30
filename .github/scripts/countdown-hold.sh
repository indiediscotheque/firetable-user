#!/usr/bin/env bash
# Should a publish wait for the year-end countdown to be over? On December 31,
# the day of the countdown, until 2:00 that night (number one starts at midnight
# and plays to its end), in the room's time zone; December 30 publishes as any
# other day (the owner, December 30, 2026). The same hours firetable-hostbot's
# scripts/auto-update.sh holds the bot's updates, so nothing changes under the one night a year that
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
  1231*|010100|010101) echo true ;;
  *) echo false ;;
esac
