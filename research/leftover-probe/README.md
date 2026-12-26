# Leftover probe

What a test file leaves open for the next file of the same worker (servers, sockets, watchers, worker threads, timers, subprocesses), across Vitest pools. native-dom 0.0.15, Vitest 5.1.2, Node 22.24.0.

Run `npm i && mkdir -p watched && bash run.sh`; `out-*.json` holds what the second file saw.
