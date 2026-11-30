#!/bin/bash
# Waits for the Mac to be free (load5 < 9, memory free >= 30 %), then runs the two live e2e checks
# against the public domain, one after the other, at low priority. Gives up after 10 hours.
# Usage: scripts/queued-live-e2e.sh [base-url]   (log: ~/Library/Logs/opc-live-e2e.log)
BASE="${1:-https://ontariopaystubchecker.ca}"
LOG="$HOME/Library/Logs/opc-live-e2e.log"
cd "$(dirname "$0")/.." || exit 1
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }
log "queued: $BASE"
deadline=$(( $(date +%s) + 36000 ))
while :; do
  load5=$(sysctl -n vm.loadavg | awk '{print $3}')
  free=$(memory_pressure -Q 2>/dev/null | awk -F': ' '/free percentage/{gsub("%","",$2); print $2}')
  if awk -v l="$load5" -v f="${free:-0}" 'BEGIN{exit !(l < 9 && f >= 30)}'; then break; fi
  if [ "$(date +%s)" -gt "$deadline" ]; then log "GAVE UP after 10 h (last load5=$load5 free=$free%)"; exit 3; fi
  sleep 120
done
log "admitted: load5=$load5 free=$free%"
nice -n 10 node scripts/e2e.mjs "$BASE" >> "$LOG" 2>&1; e1=$?
log "e2e.mjs exit $e1"
nice -n 10 node scripts/clock-e2e.mjs "$BASE" /clock >> "$LOG" 2>&1; e2=$?
log "clock-e2e.mjs exit $e2"
log "DONE e2e=$e1 clock=$e2"
