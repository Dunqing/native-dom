R=/tmp/claude-0/s/359555282992/scratchpad/tools/run.sh
for s in directus element-web n8n; do bash $R $s aa warm; done
for s in directus element-web n8n; do
  bash $R $s base r1; bash $R $s head r1; bash $R $s aa r1
  bash $R $s head r2; bash $R $s aa r2; bash $R $s base r2
done
echo ALLDONE
