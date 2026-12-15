// Checks that each native binding loads where its platform package says it does, by
// reading the binary's own headers. The smoke tests run on the build runners, which are
// newer than most users' machines, so they can't catch a binding that needs a newer OS or
// runtime library than the runner has. 0.0.11's Linux x64 binding needed glibc 2.43 and
// its Windows bindings needed VCRUNTIME140.dll (from the Visual C++ Redistributable,
// which Node doesn't ship); both passed the runner smoke tests.
//
// Usage: node scripts/check-binding-compat.mjs [dir-or-file...]  (default: npm/)
// Each `.node` file found is checked against the limits for the target in its name.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

// The oldest platform each binding must load on. glibc 2.17 is napi-rs's cross toolchain;
// the macOS floors are MACOSX_DEPLOYMENT_TARGET in native-core.yml and Rust's aarch64
// default.
const limits = {
  "darwin-arm64": { format: "macho", cpu: 0x0100000c, macos: [11, 0] },
  "darwin-x64": { format: "macho", cpu: 0x01000007, macos: [10, 13] },
  "linux-arm64-gnu": { format: "elf", machine: 183, glibc: [2, 17] },
  "linux-x64-gnu": { format: "elf", machine: 62, glibc: [2, 17] },
  "linux-arm64-musl": { format: "elf", machine: 183, musl: true },
  "linux-x64-musl": { format: "elf", machine: 62, musl: true },
  "win32-arm64-msvc": { format: "pe", machine: 0xaa64 },
  "win32-x64-msvc": { format: "pe", machine: 0x8664 }
};

// DLLs a clean Windows 10 or later doesn't have. The Universal CRT (api-ms-win-crt-*)
// ships with the OS; vcruntime and msvcp come only with the Visual C++ Redistributable.
const redistributableDll = /^(vcruntime|msvcp|concrt|vccorlib)\d+(_\d+)?\.dll$/i;

const inputs = process.argv.slice(2);
const files = (inputs.length ? inputs : [join(packageDir, "npm")]).flatMap(findBindings);
if (files.length === 0) throw new Error(`no .node files in ${inputs.join(" ") || "npm/"}`);

let failures = 0;
for (const file of files) {
  const target = Object.keys(limits).find((name) => basename(file).endsWith(`.${name}.node`));
  if (!target) {
    console.error(`FAIL ${file}: no limits for this target`);
    failures++;
    continue;
  }
  const problems = [];
  const summary = check(readFileSync(file), limits[target], problems);
  if (problems.length) {
    failures++;
    console.error(`FAIL ${target}: ${summary}\n  ${problems.join("\n  ")}`);
  } else {
    console.log(`ok   ${target}: ${summary}`);
  }
}
if (failures) {
  console.error(`${failures} of ${files.length} bindings need a newer platform than they declare`);
  process.exit(1);
}

function findBindings(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .sort()
    .flatMap((name) => {
      const child = join(path, name);
      if (statSync(child).isDirectory()) return findBindings(child);
      return name.endsWith(".node") ? [child] : [];
    });
}

function check(buf, limit, problems) {
  const format =
    buf.readUInt32BE(0) === 0x7f454c46 ? "elf" : buf.readUInt16LE(0) === 0x5a4d ? "pe" : "macho";
  if (format !== limit.format) {
    problems.push(`is ${format}, expected ${limit.format}`);
    return format;
  }
  if (format === "elf") return checkElf(buf, limit, problems);
  if (format === "pe") return checkPe(buf, limit, problems);
  return checkMachO(buf, limit, problems);
}

function checkElf(buf, limit, problems) {
  if (buf[4] !== 2 || buf[5] !== 1) throw new Error("only 64-bit little-endian ELF is supported");
  const machine = buf.readUInt16LE(18);
  if (machine !== limit.machine) problems.push(`e_machine ${machine}, expected ${limit.machine}`);
  const shoff = Number(buf.readBigUInt64LE(40));
  const shentsize = buf.readUInt16LE(58);
  const shnum = buf.readUInt16LE(60);
  const sections = Array.from({ length: shnum }, (_, i) => {
    const at = shoff + i * shentsize;
    return {
      type: buf.readUInt32LE(at + 4),
      offset: Number(buf.readBigUInt64LE(at + 24)),
      size: Number(buf.readBigUInt64LE(at + 32)),
      link: buf.readUInt32LE(at + 40),
      info: buf.readUInt32LE(at + 44)
    };
  });
  const cstr = (at) => buf.toString("latin1", at, buf.indexOf(0, at));

  const needed = [];
  const dynamic = sections.find((s) => s.type === 6); // SHT_DYNAMIC
  if (dynamic) {
    const strtab = sections[dynamic.link].offset;
    for (let at = dynamic.offset; at < dynamic.offset + dynamic.size; at += 16) {
      const tag = buf.readBigInt64LE(at);
      if (tag === 0n) break;
      if (tag === 1n) needed.push(cstr(strtab + Number(buf.readBigUInt64LE(at + 8)))); // DT_NEEDED
    }
  }

  const versions = [];
  const verneed = sections.find((s) => s.type === 0x6ffffffe); // SHT_GNU_verneed
  if (verneed) {
    const strtab = sections[verneed.link].offset;
    let entry = verneed.offset;
    for (let i = 0; i < verneed.info; i++) {
      let aux = entry + buf.readUInt32LE(entry + 8);
      for (let j = 0; j < buf.readUInt16LE(entry + 2); j++) {
        versions.push(cstr(strtab + buf.readUInt32LE(aux + 8)));
        aux += buf.readUInt32LE(aux + 12);
      }
      entry += buf.readUInt32LE(entry + 12);
    }
  }
  const glibc = versions
    .map((v) => /^GLIBC_(\d+)\.(\d+)/.exec(v))
    .filter(Boolean)
    .map((m) => [Number(m[1]), Number(m[2])])
    .reduce((max, v) => (compare(v, max) > 0 ? v : max), [0, 0]);

  if (limit.musl) {
    if (versions.length) {
      problems.push(`has glibc symbol versions: ${[...new Set(versions)].join(", ")}`);
    }
    const extra = needed.filter((name) => name !== "libc.so");
    if (extra.length) problems.push(`needs libraries besides musl's libc.so: ${extra.join(", ")}`);
    return `musl, needs ${needed.join(", ")}`;
  }
  if (compare(glibc, limit.glibc) > 0) {
    problems.push(`needs glibc ${glibc.join(".")}, more than ${limit.glibc.join(".")}`);
  }
  return `glibc ${glibc.join(".")}, needs ${needed.join(", ")}`;
}

function checkPe(buf, limit, problems) {
  const pe = buf.readUInt32LE(0x3c);
  const machine = buf.readUInt16LE(pe + 4);
  if (machine !== limit.machine) {
    problems.push(`machine 0x${machine.toString(16)}, expected 0x${limit.machine.toString(16)}`);
  }
  const sectionCount = buf.readUInt16LE(pe + 6);
  const optional = pe + 24;
  if (buf.readUInt16LE(optional) !== 0x20b) throw new Error("only PE32+ is supported");
  const importRva = buf.readUInt32LE(optional + 112 + 8); // data directory 1
  const sectionTable = optional + buf.readUInt16LE(pe + 20);
  const sections = Array.from({ length: sectionCount }, (_, i) => {
    const at = sectionTable + i * 40;
    return {
      rva: buf.readUInt32LE(at + 12),
      size: Math.max(buf.readUInt32LE(at + 8), buf.readUInt32LE(at + 16)),
      raw: buf.readUInt32LE(at + 20)
    };
  });
  const offset = (rva) => {
    const s = sections.find((s) => rva >= s.rva && rva < s.rva + s.size);
    if (!s) throw new Error(`RVA 0x${rva.toString(16)} is in no section`);
    return rva - s.rva + s.raw;
  };
  const dlls = [];
  for (let at = offset(importRva); buf.readUInt32LE(at + 12) !== 0; at += 20) {
    const name = offset(buf.readUInt32LE(at + 12));
    dlls.push(buf.toString("latin1", name, buf.indexOf(0, name)));
  }
  const redistributable = dlls.filter((dll) => redistributableDll.test(dll));
  if (redistributable.length) {
    problems.push(
      `imports ${redistributable.join(", ")} from the Visual C++ Redistributable, which Node doesn't ship`
    );
  }
  return `imports ${[...new Set(dlls.map((d) => d.toLowerCase()))].sort().join(", ")}`;
}

function checkMachO(buf, limit, problems) {
  if (buf.readUInt32LE(0) !== 0xfeedfacf) throw new Error("only thin 64-bit Mach-O is supported");
  const cpu = buf.readUInt32LE(4);
  if (cpu !== limit.cpu) {
    problems.push(`cputype 0x${cpu.toString(16)}, expected 0x${limit.cpu.toString(16)}`);
  }
  const decode = (v) => [v >>> 16, (v >>> 8) & 0xff];
  let minos;
  for (let i = 0, at = 32; i < buf.readUInt32LE(16); i++, at += buf.readUInt32LE(at + 4)) {
    const cmd = buf.readUInt32LE(at);
    if (cmd === 0x32) minos = decode(buf.readUInt32LE(at + 12)); // LC_BUILD_VERSION
    if (cmd === 0x24) minos = decode(buf.readUInt32LE(at + 8)); // LC_VERSION_MIN_MACOSX
  }
  if (!minos) {
    problems.push("no minimum macOS version");
    return "no minimum macOS version";
  }
  if (compare(minos, limit.macos) > 0) {
    problems.push(`needs macOS ${minos.join(".")}, more than ${limit.macos.join(".")}`);
  }
  return `macOS ${minos.join(".")}`;
}

function compare(a, b) {
  return a[0] - b[0] || a[1] - b[1];
}
