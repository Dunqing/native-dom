export interface BenchResult {
  name: string;
  milliseconds: number;
}

export function bench(name: string, fn: () => void): BenchResult {
  const start = performance.now();
  fn();
  return { name, milliseconds: performance.now() - start };
}

