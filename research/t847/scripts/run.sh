#!/bin/bash
# usage: run.sh <workspace dir> <label> [prof]  -- 8 heavy ckeditor files, one worker, native-dom
T=$1; LABEL=$2; PROF=$3
FILES="src/plugins/ai_assistant/ai_assistant_ui.spec.ts src/plugins/vim/vim_editing.spec.ts src/plugins/block_drag_handle.spec.ts src/plugins/content_embed/content_embed.spec.ts src/plugins/mention/slash_commands.spec.ts src/plugins/math/math_ui.spec.ts src/plugins/todo_list_multistate/todo_list_multistate_toolbar.spec.ts src/plugins/toolbar_group_menu.spec.ts"
cd $T/packages/ckeditor5
export PLAYWRIGHT_BROWSERS_PATH=/home/user/pw-browsers
if [ -n "$PROF" ]; then rm -rf /home/user/runs/$LABEL.prof; mkdir -p /home/user/runs/$LABEL.prof
  export NODE_OPTIONS="--cpu-prof --cpu-prof-interval=1000 --cpu-prof-dir=/home/user/runs/$LABEL.prof --require=/home/user/monitor-native-dom/src/realworld-cpu-prof-exit.cjs"; fi
S=$(date +%s.%N)
pnpm exec vitest run --config vitest.native.config.ts --maxWorkers=1 --reporter=json --outputFile=/home/user/runs/$LABEL.json $FILES > /home/user/runs/$LABEL.log 2>&1
E=$(date +%s.%N)
python3 -c "
import json;d=json.load(open('/home/user/runs/$LABEL.json'))
s=sum(a.get('duration') or 0 for f in d['testResults'] for a in f['assertionResults'] if a['status']=='passed')
print('$LABEL', 'pass',d['numPassedTests'],'fail',d['numFailedTests'],'summed %.2f'%(s/1000),'wall %.1f'%($E-$S))"
