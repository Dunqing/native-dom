#!/usr/bin/env node
// Checks the links in the repository's Markdown files and llms.txt, tracked or not ignored:
// relative links and links to this repository's main branch on GitHub must name a file or
// directory, and a #fragment must name a heading (GitHub's slug) or an explicit anchor of
// the Markdown file it points to. Other URLs aren't fetched. Exits 1 and lists each broken
// link. Usage: pnpm -w docs:links
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoUrl = /^https:\/\/github\.com\/Dunqing\/native-dom\/(?:blob|tree)\/main\/([^?#]*)(#.*)?$/;

const tracked = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md", "llms.txt"],
  {
    cwd: root,
    encoding: "utf8"
  }
)
  .split("\0")
  .filter((file) => file !== "" && existsSync(join(root, file)));

const anchorCache = new Map();

// Markdown with fenced code blocks and inline code removed, so examples aren't read as links
// or headings. Line breaks are kept.
function prose(text) {
  let open = null;
  return text
    .split("\n")
    .map((line) => {
      const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (open === null) {
        if (fence !== null) {
          open = fence[1];
          return "";
        }
        return line;
      }
      // Only a fence of the opening character, at least as long and with nothing after it,
      // closes the block.
      if (
        fence !== null &&
        fence[1][0] === open[0] &&
        fence[1].length >= open.length &&
        fence[2].trim() === ""
      ) {
        open = null;
      }
      return "";
    })
    .join("\n");
}

// The decoded form of a URL part, or null when it isn't valid percent-encoding.
function decode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

// GitHub's heading slug: lowercase, drop what isn't a letter, number, space, hyphen or
// underscore, spaces to hyphens; repeated slugs get -1, -2, ...
function slug(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, "")
    .replace(/ /g, "-");
}

function anchorsOf(file) {
  let anchors = anchorCache.get(file);
  if (anchors !== undefined) {
    return anchors;
  }
  anchors = new Set();
  const counts = new Map();
  const text = readFileSync(join(root, file), "utf8");
  const lines = prose(text).split("\n");
  lines.forEach((line, index) => {
    // ATX headings, and setext headings (a paragraph line underlined with = or -).
    const atx = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    const setext =
      atx === null &&
      /^ {0,3}(=+|-+)\s*$/.test(lines[index + 1] ?? "") &&
      /^ {0,3}[^\s#>|*+-]/.test(line) &&
      !/^\s*\d+[.)]\s/.test(line);
    const heading = atx?.[1] ?? (setext ? line.trim() : null);
    if (heading !== null) {
      const base = slug(heading);
      const count = counts.get(base) ?? 0;
      counts.set(base, count + 1);
      anchors.add(count === 0 ? base : `${base}-${count}`);
    }
  });
  for (const match of text.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) {
    anchors.add(match[1]);
  }
  anchorCache.set(file, anchors);
  return anchors;
}

function linksOf(text) {
  const links = [];
  const body = prose(text).replace(/`[^`\n]*`/g, (code) => " ".repeat(code.length));
  const lines = body.split("\n");
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      links.push({ target: match[1], line: index + 1 });
    }
    for (const match of line.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+"[^"]*")?\s*$/g)) {
      links.push({ target: match[1], line: index + 1 });
    }
    for (const match of line.matchAll(/<a\s+[^>]*href="([^"]+)"/g)) {
      links.push({ target: match[1], line: index + 1 });
    }
  });
  // Bare repository URLs, as llms.txt may name them outside link syntax, without the
  // punctuation that ends a sentence. Reference definitions were read above.
  lines.forEach((line, index) => {
    if (/^\s*\[[^\]]+\]:/.test(line)) {
      return;
    }
    for (const match of line.matchAll(
      /(?<![(<"])(https:\/\/github\.com\/Dunqing\/native-dom\/(?:blob|tree)\/main\/[^\s)>"`]+)/g
    )) {
      links.push({ target: match[1].replace(/[.,;:!?]+$/, ""), line: index + 1 });
    }
  });
  return links;
}

const broken = [];
let checked = 0;
for (const file of tracked) {
  const text = readFileSync(join(root, file), "utf8");
  for (const { target, line } of linksOf(text)) {
    let path;
    let fragment;
    const remote = repoUrl.exec(target);
    if (remote !== null) {
      path = decode(remote[1]);
      fragment = remote[2]?.slice(1);
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
      continue;
    } else {
      const hash = target.indexOf("#");
      const local = hash === -1 ? target : target.slice(0, hash);
      fragment = hash === -1 ? undefined : target.slice(hash + 1);
      const decoded = decode(local.split("?")[0]);
      path = local === "" ? file : decoded === null ? null : join(dirname(file), decoded);
    }
    checked++;
    const where = `${file}:${line}: ${target}`;
    const decodedFragment = fragment === undefined ? undefined : decode(fragment);
    if (path === null || decodedFragment === null) {
      broken.push(`${where} (invalid percent-encoding)`);
      continue;
    }
    path = normalize(path).replace(/\/$/, "") || ".";
    const absolute = join(root, path);
    if (!existsSync(absolute)) {
      broken.push(`${where} (no ${path})`);
      continue;
    }
    if (fragment === undefined || fragment === "" || /^L\d+(-L\d+)?$/.test(fragment)) {
      continue;
    }
    if (statSync(absolute).isDirectory() || !path.endsWith(".md")) {
      continue;
    }
    if (!anchorsOf(path).has(decodedFragment)) {
      broken.push(`${where} (no heading #${fragment} in ${path})`);
    }
  }
}

if (broken.length > 0) {
  console.error(`${broken.length} broken of ${checked} links in ${tracked.length} files:`);
  for (const entry of broken) {
    console.error(`  ${entry}`);
  }
  process.exit(1);
}
console.log(`${checked} links in ${tracked.length} files, none broken.`);
