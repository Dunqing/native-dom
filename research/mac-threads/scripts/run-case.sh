# Shared by the two drivers. A test failure can still have a complete report.
run_case() {
  local prefix="$out/$1.$2" code=0
  if [ -s "$prefix.json" ] && [ -s "$prefix.time" ]; then return; fi
  pmset -g batt | grep -q 'AC Power' || exit 3
  date -u '+%Y-%m-%dT%H:%M:%SZ' > "$prefix.start"
  ps -Ao %cpu,comm -r | head -11 > "$prefix.idle"
  "$here/one.sh" "$1" "$3" "$prefix" "${4:-8}" > "$prefix.log" 2>&1 || code=$?
  if [ ! -s "$prefix.json" ] || [ ! -s "$prefix.time" ]; then
    tail -12 "$prefix.log"
    exit 4
  fi
  echo "$1 $2 rc=$code $(head -1 "$prefix.time")"
}
