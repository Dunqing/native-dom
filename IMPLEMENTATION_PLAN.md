# Task: Finish Next Project Hardening Steps

## Stages

### Stage 1: Benchmark Freshness

- **Goal**: Make real-world benchmark commands build or otherwise use fresh runtime/Vitest environment artifacts so stale `dist` files cannot skew measurements.
- **Depends on**: none
- **Parallel**: no
- **Success criteria**: Bench scripts are updated and bench package typecheck/list or a small benchmark command still works.
- **Status**: Complete

### Stage 2: Performance Regression Guard

- **Goal**: Add machine-readable real-world baselines and a command that compares current results against those baselines with clear deltas.
- **Depends on**: Stage 1
- **Parallel**: no
- **Success criteria**: Guard command runs against a sample JSON result and reports pass/fail deterministically.
- **Status**: Not Started

### Stage 3: Compatibility Expansion Tracking

- **Goal**: Expand the happy-dom compatibility manifest/checklist beyond the currently green selected upstream areas so browser/fetch, CSS/CSSOM, shadow DOM/custom elements, navigation/history, and WebSocket are tracked explicitly.
- **Depends on**: Stage 2
- **Parallel**: no
- **Success criteria**: Manifest/checklist document the expanded areas and out-of-scope decisions clearly.
- **Status**: Not Started

### Stage 4: Release Readiness

- **Goal**: Run the appropriate release-readiness checks and document the next package release path.
- **Depends on**: Stage 3
- **Parallel**: no
- **Success criteria**: Release checks that are feasible locally pass, or any blockers are recorded with exact commands and errors.
- **Status**: Not Started
