export default class Resolved {
  onInit(vitest) {
    for (const project of vitest.projects) {
      const { name, pool, maxWorkers, isolate } = project.config;
      console.log("[resolved]", JSON.stringify({ name, pool, maxWorkers, isolate }));
    }
  }
}
