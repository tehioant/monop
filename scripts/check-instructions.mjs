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
  const used = new Set();
  const prose = text.replace(/^ *(```|~~~)[^]*?^ *\1/gm, "");
  for (const [, heading] of prose.matchAll(/^ {0,3}#{1,6}\s+(.+)$/gm)) {
    const slug = heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_ -]/gu, "")
      .replaceAll(" ", "-");
    let id = slug;
    for (let i = 1; used.has(id); i++) id = `${slug}-${i}`;
    if (id === fragment) return true;
    used.add(id);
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
  checkDocs(paths, read, errors);
  return { guides, errors };
}

function isCheckoutPath(path) {
  if (["packages/app/dist/", "packages/app/.env.local"].includes(path))
    return false;
  return /^(packages|docs|scripts|tools|ops|\.github)\//.test(path);
}

function checkDocPaths(line, local, paths, fail) {
  // Only unambiguous checkout paths, not endpoints, generated data or CLI examples.
  for (const [, path] of line.matchAll(/`([\w./-]+)`/g)) {
    if (/^\.\.?\//.test(path)) {
      if (!paths.has(local(path))) fail(`missing path: ${path}`);
    } else if (isCheckoutPath(path) && !paths.has(path.replace(/\/$/, ""))) {
      fail(`missing path: ${path}`);
    }
  }
}

function reference(label) {
  return label.trim().toLowerCase().replace(/\s+/g, " ");
}

function proseLines(markdown) {
  const lines = [];
  let fence;
  const source = markdown.split(/\r?\n/);
  for (const [i, line] of source.entries()) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = undefined;
      continue;
    }
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence || line.startsWith("    ")) continue;
    let text = line.replace(/`[^`]*`/g, "");
    // Keep diagnostics on the definition line even for indented destinations.
    if (/^ {0,3}\[[^\]]+\]:\s*$/.test(line)) {
      const next = source[i + 1]?.trim();
      if (next && !/^(?:```|~~~|\[[^\]]+\]:)/.test(next)) text += ` ${next}`;
    }
    lines.push({ i, line, text });
  }
  return lines;
}

const definitionPattern = /^ {0,3}\[([^\]]+)\]:\s*(\S.*)$/;

function checkDocs(paths, read, errors) {
  for (const guide of [...paths.keys()].sort()) {
    if (!paths.get(guide) || !/^(README\.md|docs\/.+\.md)$/.test(guide))
      continue;
    const local = (path) => join(dirname(guide), path).replace(/\/$/, "");
    const context = { guide, paths, local, read, errors };
    const lines = proseLines(read(guide));
    const labels = new Set(
      lines.flatMap(({ text }) => {
        const definition = text.match(definitionPattern);
        return definition ? [reference(definition[1])] : [];
      }),
    );
    for (const { i, line, text } of lines) {
      const fail = (message) => errors.push(`${guide}:${i + 1}: ${message}`);
      for (const [, title, label] of text.matchAll(
        /\[([^\]]+)\]\[([^\]]*)\]/g,
      )) {
        if (!labels.has(reference(label || title)))
          fail(`missing reference: ${label || title}`);
      }
      checkLinks(text, context, fail);
      checkDocPaths(line, local, paths, fail);
    }
  }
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
  const definition = line.match(definitionPattern);
  const targets = Array.from(
    line.matchAll(/\]\(([^)]*)\)/g),
    (match) => match[1],
  );
  if (definition) targets.push(definition[2]);
  for (const raw of targets) {
    const link = raw
      .trim()
      .replace(/\s+(?:"[^"]*"|'[^']*')$/, "")
      .replace(/^<(.+)>$/, "$1");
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
