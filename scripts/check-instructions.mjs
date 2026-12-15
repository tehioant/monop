import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path/posix";

function inventory(root, dir = "", paths = new Map()) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (["node_modules", ".git"].includes(entry.name) || entry.isSymbolicLink())
      continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) inventory(root, path, paths);
    if (entry.isFile() || entry.isDirectory()) paths.set(path, entry.isFile());
  }
  return paths;
}

function hasHeading(text, fragment) {
  const prose = text.replace(/^ *```[^]*?^ *```/gm, "");
  for (const [, heading] of prose.matchAll(/^ {0,3}#{1,6}\s+(.+)$/gm)) {
    const slug = heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_ -]/gu, "")
      .replaceAll(" ", "-");
    if (slug === fragment) return true;
  }
  return false;
}

function validCommand(command, local, paths, read) {
  const npm = /^npm (?:run ([\w:.-]+)|(test|start))$/.exec(command);
  if (npm) {
    const manifest = local("package.json");
    if (!paths.get(manifest)) return false;
    const scripts = JSON.parse(read(manifest)).scripts;
    const body = scripts?.[npm[1] ?? npm[2]];
    return typeof body === "string" && body.trim().length > 0;
  }
  const node =
    /^node --test(?: --test-reporter=tap)?(?: --test-name-pattern='\^([\w -]+)')? ([\w./-]+\.test\.[cm]?[jt]s)$/.exec(
      command,
    );
  if (!node || !paths.get(local(node[2]))) return false;
  const [, prefix, file] = node;
  if (!prefix) return true;
  const names = read(local(file)).matchAll(/^test\(['"]([^'"]+)/gm);
  return [...names].some(([, name]) => name.startsWith(prefix));
}

export function checkInstructions(root) {
  const paths = inventory(root);
  const guides = [...paths.keys()]
    .filter((path) => paths.get(path) && /(^|\/)AGENTS\.md$/.test(path))
    .sort();
  const errors = [];
  const read = (path) =>
    paths.get(path) ? readFileSync(join(root, path), "utf8") : "";
  for (const required of [
    "AGENTS.md",
    "packages/app/AGENTS.md",
    "packages/server/AGENTS.md",
  ]) {
    if (!guides.includes(required)) errors.push(`${required}: missing guide`);
  }
  for (const guide of guides) {
    const dir = dirname(guide);
    const local = (path) => join(dir, path).replace(/\/$/, "");
    const text = read(guide);
    if (!text.trim()) errors.push(`${guide}: empty guide`);
    checkLines(text, { guide, paths, local, read, errors });
  }
  return { guides, errors };
}

function checkLines(text, context) {
  const { guide, paths, local, read, errors } = context;
  const lines = text.split(/\r?\n/);
  let fenced = false;
  for (const [i, line] of lines.entries()) {
    const fail = (message) => errors.push(`${guide}:${i + 1}: ${message}`);
    const checkCommand = (command) => {
      if (!validCommand(command, local, paths, read))
        fail(`invalid command: ${command}`);
    };
    if (line.trim().startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    if (fenced) {
      if (line.trim() && !line.trim().startsWith("#"))
        checkCommand(line.trim());
      continue;
    }
    checkLinks(line, context, fail);
    for (const [, value] of line.matchAll(/`([^`]+)`/g)) {
      if (/\s/.test(value)) checkCommand(value);
      else if (
        /[./]/.test(value) &&
        !paths.has(value.startsWith("packages/") ? value : local(value))
      )
        fail(`missing path: ${value}`);
    }
  }
  if (fenced) errors.push(`${guide}: unclosed command fence`);
}

function checkLinks(line, { guide, paths, local, read }, fail) {
  for (const [, link] of line.matchAll(/\]\(([^)]*)\)/g)) {
    if (/^(https?:|mailto:)/.test(link)) continue;
    const [target, fragment] = link.split(/#(.*)/);
    const path = target ? local(target) : guide;
    if (!link || !paths.has(path)) fail(`missing link: ${link}`);
    else if (
      fragment &&
      (!path.endsWith(".md") || !hasHeading(read(path), fragment))
    )
      fail(`missing heading: ${link}`);
  }
}

if (import.meta.main) {
  const { guides, errors } = checkInstructions(process.cwd());
  console.log(`Checked ${guides.length} instruction files`);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  }
}
