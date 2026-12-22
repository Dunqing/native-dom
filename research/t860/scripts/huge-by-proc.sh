# t860: max AnonHugePages per process (pid, first 80 chars of cmdline) while a run goes on.
while true; do for f in /proc/[0-9]*/smaps_rollup; do p=${f#/proc/}; p=${p%%/*}; h=$(awk '/^AnonHugePages/{print $2}' $f 2>/dev/null); [ -n "$h" ] && [ "$h" -gt 0 ] && echo "$p $h $(tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | cut -c1-80)"; done; sleep 0.5; done
