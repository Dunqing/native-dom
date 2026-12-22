// t860: list mappings madvised MADV_HUGEPAGE (VmFlags hg) with size and Rss.
import { readFileSync } from "node:fs";
await import(process.argv[2]);
for (const block of readFileSync("/proc/self/smaps", "utf8").split(/\n(?=[0-9a-f]+-)/)) {
  if (!/^VmFlags:.*\bhg\b/m.test(block)) continue;
  const [a, b] = block.split(" ")[0].split("-").map((x) => parseInt(x, 16));
  console.log(((b - a) / 2 ** 20).toFixed(1) + " MiB", "rss", /^Rss:\s+(\d+)/m.exec(block)[1], "kB");
}
