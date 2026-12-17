#!/usr/bin/env bash
# Phase 2, combined prototype and Element Web (default pool: threads, from its config).
cd /home/user/t835
R=scripts/rounds.sh; D=/home/user/t835/data/p2
$R $D/vueuse-all vueuse 5.1.0 3 base:native-dom all:native-dom base:happy-dom all:happy-dom
$R $D/ew-threads element-web 5.1.2 2 base:native-dom aa:native-dom p3:native-dom all:native-dom base:happy-dom all:happy-dom
echo PHASE2B DONE
