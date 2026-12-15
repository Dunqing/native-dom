export default {
  test: {
    pool: "vmThreads",
    isolate: false,
    environment: "node",
    include: ["test/**/*.test.ts"],
    fsModuleCache: false
  }
};
