| Suite | Pool | 57f33da passed/failed/skipped/total (exit) | b90a068 passed/failed/skipped/total (exit) | New failures |
|---|---|---|---|---|
| tanstack-react-query | vmThreads | 447/0/0/447 (0) | 447/0/0/447 (0) | 0 |
| tanstack-react-query | vmForks | 447/0/0/447 (0) | 447/0/0/447 (0) | 0 |
| tanstack-solid-query | vmThreads | 259/0/0/259 (0) | 259/0/0/259 (0) | 0 |
| tanstack-solid-query | vmForks | 259/0/0/259 (0) | 259/0/0/259 (0) | 0 |
| nuxt-ui | vmThreads | 3273/3/1157/4433 (0) | 3273/3/1157/4433 (0) | 0 |
| nuxt-ui | vmForks | 3273/3/1157/4433 (0) | 3273/3/1157/4433 (0) | 0 |
| element-plus | vmThreads | 2443/2/166/2611 (1) | 2443/2/166/2611 (1) | 0 |
| element-plus | vmForks | 2443/2/166/2611 (1) | 2443/2/166/2611 (1) | 0 |
| trilium-client | default | 10500/0/157/10657 (0) | 10500/0/157/10657 (0) | 0 |
| mantine | default | 14839/0/2436/17275 (0) | 14839/0/2436/17275 (0) | 0 |
| react-hook-form | default | 2005/0/7/2012 (0) | 2005/0/7/2012 (0) | 0 |
| tanstack-lit-query | vmThreads | 307/0/1/308 (0) | 307/0/1/308 (0) | 0 |
| tanstack-lit-query | vmForks | 307/0/1/308 (0) | 307/0/1/308 (0) | 0 |
| tanstack-query-core | vmThreads | 1655/3/0/1658 (1) | 1655/3/0/1658 (1) | 0 |
| tanstack-query-core | vmForks | 1655/3/0/1658 (1) | 1655/3/0/1658 (1) | 0 |
| vueuse | vmThreads | 921/4/6/932 (1) | 921/4/6/932 (1) | 0 |
| vueuse | vmForks | 925/0/6/932 (0) | 925/0/6/932 (0) | 0 |
| reka-ui-core | vmThreads | 7071/3/95/7169 (1) | 7070/4/95/7169 (1) | 0 |
| reka-ui-core | vmForks | 7071/3/95/7169 (1) | 7071/3/95/7169 (1) | 0 |
| radix-ui | vmThreads | 1188/0/9/1204 (0) | 1188/0/9/1204 (0) | 0 |
| radix-ui | vmForks | 1188/0/9/1204 (0) | 1188/0/9/1204 (0) | 0 |
| lexical | vmThreads | 11589/0/271/11875 (0) | 11589/0/271/11875 (0) | 0 |
| lexical | vmForks | 11589/0/271/11875 (0) | 11589/0/271/11875 (0) | 0 |
| tiptap | vmThreads | 2607/0/12/2619 (0) | 2607/0/12/2619 (0) | 0 |
| tiptap | vmForks | 2607/0/12/2619 (0) | 2607/0/12/2619 (0) | 0 |
| svelte | vmThreads | 8661/0/144/8805 (0) | 8661/0/144/8805 (0) | 0 |
| svelte | vmForks | 8661/0/144/8805 (0) | 8661/0/144/8805 (0) | 0 |
| tldraw-editor | vmThreads | 1185/0/104/1289 (0) | 1185/0/104/1289 (0) | 0 |
| tldraw-editor | vmForks | 1185/0/104/1289 (0) | 1185/0/104/1289 (0) | 0 |
| tldraw-ui | vmThreads | 395/0/1/396 (0) | 395/0/1/396 (0) | 0 |
| tldraw-ui | vmForks | 395/0/1/396 (0) | 395/0/1/396 (0) | 0 |
| antd | vmThreads | 1980/0/31/2011 (0) | 1980/0/31/2011 (0) | 0 |
| antd | vmForks | 1980/0/31/2011 (0) | 1980/0/31/2011 (0) | 0 |
| element-plus | default | 2444/1/166/2611 (0) | 2444/1/166/2611 (0) | 0 |

Fixed in head (fail on base only), reka-ui-core:vmThreads:
  - src/ConfigProvider/translations.test.ts > translations on ConfigProvider > Toast > announces the messages it is given
