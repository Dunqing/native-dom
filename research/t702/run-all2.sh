#!/usr/bin/env bash
set -uo pipefail
S=/tmp/claude-0/s/604540602877/scratchpad
export PATH=/opt/node26/bin:$PATH
V="a=/home/user/v/inst-a b=/home/user/v/inst-b c=/home/user/v/inst-c c2=/home/user/v/inst-c2 d=/home/user/v/inst-d"
cd $S/t702
python3 drive.py element-web 4 6 702 $S/t702/data $V
python3 drive.py tanstack-react-query 4 21 7021 $S/t702/data $V
