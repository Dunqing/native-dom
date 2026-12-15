#!/bin/bash
# Wait until foreign CPU stays under 30% for 20 consecutive seconds (max 90 min). Prints waited seconds.
here=$(cd "$(dirname "$0")" && pwd)
quiet=0 waited=0
while [ $quiet -lt 4 ] && [ $waited -lt 4 ]; do
  f=$(bash "$here/foreign.sh")
  if [ "$f" -lt 30 ]; then quiet=$((quiet+2)); else quiet=0; fi
  sleep 2; waited=$((waited+2))
done
echo $waited
