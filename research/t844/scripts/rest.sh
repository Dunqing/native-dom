#!/usr/bin/env bash
# t844: the remaining suites after VueUse. Same rotation and sides as t835's phase2 scripts.
cd /home/user/t844
R=scripts/rounds.sh; D=/home/user/t844/data
HARNESS=browser $R $D/preact-threads preact 5.0.0 5 base aa head
HARNESS=browser $R $D/bus-threads base-ui-solid 5.1.0 3 base aa head
$R $D/ew-nd element-web 5.1.2 3 base:native-dom aa:native-dom head:native-dom
$R $D/ew-hd element-web 5.1.2 3 base:happy-dom head:happy-dom
echo REST DONE
