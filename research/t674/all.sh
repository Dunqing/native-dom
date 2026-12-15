#!/usr/bin/env bash
OUT=/home/user/wip/research/t674/raw
B=/tmp/claude-0/s/543095576283/scratchpad/bin
for pair in tanstack-lit-query:tanstack-query svelte:svelte radix-ui:radix-ui react-hook-form:react-hook-form vueuse:vueuse reka-ui-core:reka-ui nuxt-ui:nuxt-ui element-plus:element-plus tiptap:tiptap lexical:lexical ariakit:ariakit tldraw-editor:tldraw tldraw-ui:tldraw mantine:mantine mui-material:mui chatwoot:chatwoot directus:directus element-web:element-web n8n:n8n mattermost:mattermost; do
  s=${pair%%:*}; c=${pair#*:}
  echo "=== $s $(date -u +%H:%M)"
  $B/run-suite.sh "$s" "$c" 2 "$OUT"
  (cd /home/user/wip && git add research/t674 && GIT_AUTHOR_NAME=Dunqing GIT_COMMITTER_NAME=Dunqing GIT_AUTHOR_EMAIL=x GIT_COMMITTER_EMAIL=x true)
done
echo ALLDONE
