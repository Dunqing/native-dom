## bits-ui · browser at `6e686c6`

Median wall time. **Speed = reference ÷ native-dom**. Above 1× favors native-dom. A dash means no valid comparison.

### Browser mode vs Chromium

| Project (pool) | Reference | native-dom | Reference time | Speed | Status |
| --- | --- | ---: | ---: | ---: | --- |
| bits-ui (threads) | chromium | 42.05 s | 59.76 s | – | warmup failed, failed tests/run, tests changed, different tests |
| bits-ui (realmPool, end-to-end) | chromium | 48.06 s | 59.76 s | – | warmup failed, failed tests/run, tests changed, different tests |

<details>
<summary>Test counts, timing ranges, CPU and memory</summary>

Pairs show native-dom / reference. A single round cannot show variability.

| Project (pool) | Reference | Planned rounds | Passed | Wall min–max (s) | Version |
| --- | --- | ---: | ---: | ---: | --- |
| bits-ui (threads) | chromium | 5 | 1616 / 1613 | 41.67–42.71 / 59.48–62.01 | – / 156.0.8078.4 |
| bits-ui (realmPool, end-to-end) | chromium | 5 | 1616 / 1613 | 47.58–48.41 / 59.48–62.01 | – / 156.0.8078.4 |

Own cost = setup + DOM CPU. A/A shows baseline install differences only.

| Project (pool) | Reference | Own cost | Ratio | Peak PSS (MB) | A/A wall, PSS |
| --- | --- | ---: | ---: | ---: | ---: |
| bits-ui (threads) | chromium | – / – | – | 1846 / 2932 | -1.4%, -0.8% |
| bits-ui (realmPool, end-to-end) | chromium | – / – | – | 2060 / 2932 | -0.0%, -13.1% |

</details>

### Left out on every side

Every side skips the same tests, so the timed workload covers less of the suite than these counts. Entries can name more than one test.

| Project | native-dom fails | A reference fails | Skip list | Files excluded | Run in place |
| --- | ---: | ---: | ---: | ---: | ---: |
| bits-ui · browser | 2 | 0 | 0 | 0 | 0 |

