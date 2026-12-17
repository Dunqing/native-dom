import type { Plugin } from "vitest/config";
import { ForksPoolWorker, type PoolOptions } from "vitest/node";

// A stand-in for @cloudflare/vitest-plugin 1.12.1: its configureVitest hook replaces the
// project's pool with one that rejects any environment but "node" when a worker starts.
class WorkersPoolWorker extends ForksPoolWorker {
  constructor(private readonly options: PoolOptions) {
    super(options);
  }

  override start(): Promise<void> {
    const { environment } = this.options.project.config;
    if (environment !== "node")
      return Promise.reject(new TypeError(`Unexpected custom environment "${environment}"`));
    return super.start();
  }
}

export function workersPlugin(): Plugin {
  return {
    name: "workers-stand-in",
    configureVitest({ project }) {
      project.config.poolRunner = {
        name: "workers-pool",
        createPoolWorker: (options) => new WorkersPoolWorker(options)
      };
      project.config.pool = "workers-pool";
    }
  };
}
