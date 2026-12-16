## bits-ui · browser at `674dc5d`

Median wall time. **Speed = reference ÷ native-dom**. Above 1× favors native-dom. A dash means no valid comparison.

### Browser mode vs Chromium

| Project (pool) | Reference | native-dom | Reference time | Speed | Status |
| --- | --- | ---: | ---: | ---: | --- |
| bits-ui (threads) | chromium | 40.22 s | 58.26 s | – | warmup failed, failed tests/run |
| bits-ui (realmPool, end-to-end) | chromium | 46.28 s | 58.26 s | – | warmup failed, failed tests/run |

<details>
<summary>Test counts, timing ranges, CPU and memory</summary>

Pairs show native-dom / reference. A single round cannot show variability.

| Project (pool) | Reference | Planned rounds | Passed | Wall min–max (s) | Version |
| --- | --- | ---: | ---: | ---: | --- |
| bits-ui (threads) | chromium | 5 | 1616 / 1612 | 40.01–40.63 / 57.62–58.85 | – / 156.0.8078.4 |
| bits-ui (realmPool, end-to-end) | chromium | 5 | 1616 / 1612 | 46.21–46.88 / 57.62–58.85 | – / 156.0.8078.4 |

Own cost = setup + DOM CPU. A/A shows baseline install differences only.

| Project (pool) | Reference | Own cost | Ratio | Peak PSS (MB) | A/A wall, PSS |
| --- | --- | ---: | ---: | ---: | ---: |
| bits-ui (threads) | chromium | – / – | – | 1873 / 2954 | -1.1%, -1.9% |
| bits-ui (realmPool, end-to-end) | chromium | – / – | – | 2058 / 2954 | -0.1%, -13.6% |

</details>

### Left out on every side

Every side skips the same tests, so the timed workload covers less of the suite than these counts. Entries can name more than one test.

| Project | native-dom fails | A reference fails | Skip list | Files excluded | Run in place |
| --- | ---: | ---: | ---: | ---: | ---: |
| bits-ui · browser | 2 | 0 | 0 | 0 | 0 |

