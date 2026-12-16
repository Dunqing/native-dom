#!/bin/bash
# Poor man's profiler on the main thread: <node> <script> <samples>.
# Prints counts of the innermost frame and of the nearest Runtime_/Builtins_ frame.
N=$1; S=$2; K=${3:-60}
$N --single-threaded $S & pid=$!
sleep 2
for i in $(seq $K); do
  gdb -p $pid -batch -ex "thread 1" -ex "bt 25" 2>/dev/null | grep -E '^#[0-9]+ ' | sed -E 's/^#[0-9]+ +(0x[0-9a-f]+ in )?//; s/\(.*//; s/^.*v8::internal:://' > /tmp/claude-0/s/787058310962/scratchpad/bt.txt
  inner=$(head -1 /tmp/claude-0/s/787058310962/scratchpad/bt.txt)
  rt=$(grep -m1 -E '^(Runtime_|Builtin|Scavenge|Heap::|MarkCompact)' /tmp/claude-0/s/787058310962/scratchpad/bt.txt)
  echo "$inner  ||  ${rt:-?}"
done | sort | uniq -c | sort -rn | head -30
kill $pid
