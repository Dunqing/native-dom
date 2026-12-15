| run | realms | collected | alive at worker exit | of those, 3+ files old | warned | warned then collected | warned, never collected | median files to collect | p90 files | median GCs | p90 GCs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| directus-base-r1 | 394 | 81 | 313 | 242 | 20 | 3 | 17 | 8 | 24 | 1 | 2 |
| directus-base-r2 | 394 | 75 | 319 | 243 | 24 | 4 | 20 | 7 | 24 | 1 | 2 |
| directus-head-r1 | 394 | 79 | 315 | 251 | 30 | 2 | 28 | 4 | 14 | 1 | 2 |
| directus-head-r2 | 394 | 58 | 336 | 263 | 28 | 0 | 28 | 4 | 12 | 1 | 1 |
| element-web-base-r1 | 697 | 49 | 648 | 391 | 46 | 1 | 45 | 1 | 5 | 1 | 2 |
| element-web-base-r2 | 697 | 57 | 640 | 385 | 50 | 6 | 44 | 2 | 9 | 1 | 3 |
| element-web-head-r1 | 697 | 54 | 643 | 388 | 52 | 1 | 51 | 1 | 4 | 1 | 2 |
| element-web-head-r2 | 697 | 30 | 667 | 406 | 48 | 2 | 46 | 2 | 5 | 1 | 2 |

| run | realms | 2+ GCs seen | of those collected | of those never collected (retained) | retained share |
|---|---|---|---|---|---|
| directus-base-r1 | 394 | 37 | 20 | 17 | 46% |
| directus-base-r2 | 394 | 45 | 24 | 21 | 47% |
| directus-head-r1 | 394 | 62 | 34 | 28 | 45% |
| directus-head-r2 | 394 | 41 | 13 | 28 | 68% |
| element-web-base-r1 | 697 | 58 | 12 | 46 | 79% |
| element-web-base-r2 | 697 | 78 | 33 | 45 | 58% |
| element-web-head-r1 | 697 | 65 | 13 | 52 | 80% |
| element-web-head-r2 | 697 | 61 | 14 | 47 | 77% |
