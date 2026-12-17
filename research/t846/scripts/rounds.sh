#!/bin/bash
# usage: rounds.sh <prefix> <rounds>; 8 heavy files, one worker; sides n22, n26, aa (= n22 again), order rotated
P=$1; N=$2
FILES="src/plugins/ai_assistant/ai_assistant_ui.spec.ts src/plugins/vim/vim_editing.spec.ts src/plugins/block_drag_handle.spec.ts src/plugins/content_embed/content_embed.spec.ts src/plugins/mention/slash_commands.spec.ts src/plugins/math/math_ui.spec.ts src/plugins/todo_list_multistate/todo_list_multistate_toolbar.spec.ts src/plugins/toolbar_group_menu.spec.ts"
cd /home/user/research-t846/scripts
for r in $(seq 1 $N); do
  case $((r % 3)) in 1) order="n22 n26 aa";; 2) order="n26 aa n22";; 0) order="aa n22 n26";; esac
  for side in $order; do
    V=node22; [ $side = n26 ] && V=node26
    ./run.sh $V ${P}r$r-$side --maxWorkers=1 $FILES
  done
done
