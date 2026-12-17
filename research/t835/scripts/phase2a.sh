#!/usr/bin/env bash
# Phase 2, short suites: interleaved rotating rounds, base/aa (A/A) vs prototypes.
cd /home/user/t835
R=scripts/rounds.sh; D=/home/user/t835/data/p2
$R $D/vueuse-forks vueuse 5.1.0 3 base:native-dom aa:native-dom p1:native-dom p2:native-dom p3:native-dom base:happy-dom aa:happy-dom p1:happy-dom p2:happy-dom p3:happy-dom
HARNESS=browser $R $D/preact-threads preact 5.0.0 5 base aa p1 p2 p3
EXTRA=--env=ND_COMPARE_POOL=realm $R $D/vueuse-realm vueuse 5.1.0 3 base:native-dom aa:native-dom p2:native-dom
HARNESS=browser POOL=realm $R $D/preact-realm preact 5.0.0 5 base aa p2
HARNESS=browser $R $D/bus-threads base-ui-solid 5.1.0 2 base aa p1 p2 p3
echo PHASE2A DONE
