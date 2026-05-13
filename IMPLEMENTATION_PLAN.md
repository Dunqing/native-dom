# Task: Finish real-world comparison, profiling, optimization, and API gap work

## Stages

### Stage 1: Real-World Comparison Mode
- **Goal**: Add a fair real-world benchmark mode that can run tracked suites under native-dom and happy-dom with comparable commands and output.
- **Depends on**: none
- **Parallel**: no
- **Success criteria**: Bench typecheck passes and at least one comparison suite reports both environments.
- **Status**: Not Started

### Stage 2: Real-World Hot-Path Profiling
- **Goal**: Add runtime/harness profiling output that identifies hot DOM paths in green real-world suites.
- **Depends on**: Stage 1
- **Parallel**: no
- **Success criteria**: Runtime and bench typecheck pass, and a focused real-world run emits useful hot-path data.
- **Status**: Not Started

### Stage 3: Trace-Driven Optimization
- **Goal**: Optimize the highest-value hot path found by Stage 2 without regressing correctness.
- **Depends on**: Stage 2
- **Parallel**: no
- **Success criteria**: Runtime tests pass and real-world comparison/profiling shows no regression on the touched suite.
- **Status**: Not Started

### Stage 4: Practical API Gap
- **Goal**: Implement the next high-use missing browser-test API that is not covered well enough today.
- **Depends on**: Stage 3
- **Parallel**: no
- **Success criteria**: Runtime tests pass and the implementation is documented in the compatibility checklist.
- **Status**: Not Started
