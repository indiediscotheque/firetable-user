#!/bin/bash
# Social posting (.github/workflows/social.yml): can this machine reach the
# server? Asked before anything is drawn or posted.
#
# DreamHost's firewall refuses a GitHub machine now and then, for minutes at a
# time: SFTP (what's been posted is kept there), or the site itself (its
# config.js says where the room's data is), times out, while another machine a
# minute later gets straight through. A run that failed for that posted
# nothing and lost nothing, but it emailed, and the post waited an hour.
#
# So: three tries here, about a minute. Reached: REACHED=true and the run goes
# on. Not reached: REACHED=false (every later step is skipped), and the run is
# started again on another machine (ATTEMPT + 1) and this one ends quietly
# with a warning. The last machine in a row (REACH_MACHINES, 3) that can't
# reach the server fails the run, so a real outage still emails.
#   .github/scripts/social-reach.sh
# Needs HOST, SFTP_USER and ~/.lftprc (the workflow's Prepare step), SITE,
# ATTEMPT, KIND, FORCE, DRY_RUN, and GH_TOKEN with actions: write.
set -u
attempt="${ATTEMPT:-1}"
case "$attempt" in ''|*[!0-9]*) attempt=1 ;; esac
machines="${REACH_MACHINES:-3}"
pause="${REACH_PAUSE:-10}" # seconds between tries, growing (tests: 0)
out="${GITHUB_ENV:-/dev/null}"

# one quick try each, not the upload's patient three
sftp_ok() { lftp -c "set net:max-retries 1; set net:timeout 15; open --env-password -u \"$SFTP_USER\" \"sftp://$HOST\"; cls -1 ." >/dev/null 2>&1; }
site_ok() { curl -fsS -o /dev/null -m 15 "${SITE}config.js" 2>/dev/null; }

# TEMPORARY, for one live test of the hand-over: the first machine of a "busy" dry run pretends SFTP is down
if [ "$attempt" = "1" ] && [ "${DRY_RUN:-}" = "true" ] && [ "${KIND:-}" = "busy" ]; then sftp_ok() { false; }; pause=1; fi

why=""
for try in 1 2 3; do
  why=""
  sftp_ok || why="SFTP"
  site_ok || why="${why:+$why and }the site"
  if [ -z "$why" ]; then
    echo "REACHED=true" >> "$out"
    echo "The server answers: SFTP and the site."
    exit 0
  fi
  echo "No answer from the server ($why), try $try."
  [ "$try" -lt 3 ] && sleep $((try * pause))
done

echo "REACHED=false" >> "$out"
if [ "$attempt" -ge "$machines" ]; then
  echo "::error::Couldn't reach the server ($why) from $machines machines in a row. Nothing was posted."
  exit 1
fi

# the same run on another machine, a little later each time
sleep $((attempt * pause * 3))
workflow="${GITHUB_WORKFLOW_REF:-}"
workflow="${workflow%@*}"
workflow="${workflow##*/}"
if gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/${workflow:-social.yml}/dispatches" \
  -f ref="$GITHUB_REF_NAME" -f "inputs[kind]=${KIND:-auto}" -f "inputs[force]=${FORCE:-false}" \
  -f "inputs[dry_run]=${DRY_RUN:-false}" -f "inputs[attempt]=$((attempt + 1))" >/dev/null; then
  echo "::warning::This machine couldn't reach the server ($why). Nothing was drawn or posted; the run was started again on another machine ($((attempt + 1)) of $machines)."
else
  echo "::error::Couldn't reach the server ($why), and couldn't start the run again on another machine. Nothing was posted."
  exit 1
fi
