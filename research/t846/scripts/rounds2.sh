#!/bin/bash
# usage: rounds2.sh <outprefix> <rounds>; 8 heavy files, one worker; base=tri, new=tri-new, aa=tri-new again
P=$1; N=$2
FILES="src/plugins/ai_assistant/ai_assistant_ui.spec.ts src/plugins/vim/vim_editing.spec.ts src/plugins/block_drag_handle.spec.ts src/plugins/content_embed/content_embed.spec.ts src/plugins/mention/slash_commands.spec.ts src/plugins/math/math_ui.spec.ts src/plugins/todo_list_multistate/todo_list_multistate_toolbar.spec.ts src/plugins/toolbar_group_menu.spec.ts"
for r in $(seq 1 $N); do
  case $((r % 3)) in 1) order="base new aa";; 2) order="new aa base";; 0) order="aa base new";; esac
  for side in $order; do
    T=/home/user/tri-new; [ $side = base ] && T=/home/user/tri
    TRI=$T ./run.sh nd ${P}r$r-$side --maxWorkers=1 $FILES
  done
done
