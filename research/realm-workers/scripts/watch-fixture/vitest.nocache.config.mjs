export default {
  test: {
    pool: "vmForks",
    isolate: false,
    environment: "node",
    include: ["test/**/*.test.ts"],
    fsModuleCache: false
  }
};
