import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parsers } from "prettier/plugins/typescript";

const root = resolve(import.meta.dirname, "..");
const target = "docs/api-reference.md";
const server = "packages/server/src";
const script = "node scripts/generate-api-reference.mjs";
const methods =
  /^(all|delete|get|head|options|patch|post|put|trace|search|propfind|proppatch|mkcol|copy|move|lock|unlock)$/;

function source(path) {
  const text = readFileSync(resolve(root, path), "utf8");
  // Use the pinned formatter's TypeScript parser; never import the room runtime.
  const { body } = parsers.typescript.parse(text, {});
  return {
    body,
    slice: (node) => text.slice(...node.range).replaceAll("\r\n", "\n"),
  };
}

function* nodes(node) {
  if (!node?.type) return;
  yield node;
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) for (const item of child) yield* nodes(item);
    else yield* nodes(child);
  }
}

function calls(node) {
  return nodes(node).filter((child) => child.type === "CallExpression");
}

const handlers = [];
function routeTransport(args, path) {
  const options = args[1];
  let transport = "HTTP";
  if (args.length === 3) {
    if (
      options.type !== "ObjectExpression" ||
      options.properties.some(
        (prop) => prop.computed || prop.type !== "Property",
      )
    ) {
      throw new Error(`Expected literal route options in ${path}`);
    }
    const upgrade = options.properties.find(
      (prop) => (prop.key.name ?? prop.key.value) === "websocket",
    );
    if (upgrade && typeof upgrade.value.value !== "boolean")
      throw new Error(`Expected a literal websocket flag in ${path}`);
    if (upgrade?.value.value) transport = "WebSocket upgrade";
  }
  return transport;
}

function httpDetails(call, slice, transport) {
  let auth = "—";
  let statuses = "—";
  if (transport === "HTTP") {
    const codes = [];
    auth = "No";
    for (const { callee, arguments: values } of calls(call)) {
      if (callee.name === "bearer") auth = "Yes";
      if (!slice(callee).startsWith("reply.")) continue;
      const name = callee.property?.name;
      if (name === "code" || name === "status") codes.push(slice(values[0]));
      if (name === "redirect") codes.push(values[1] ? slice(values[1]) : "302");
    }
    statuses = codes.length
      ? codes.map((code) => `\`${code}\``).join(", ")
      : "200 (default)";
  }
  return { auth, statuses };
}

function routeRows(file, entry) {
  const path = `${server}/${file}`;
  const { body, slice } = source(path);
  const fn = body.find(
    (node) => node.declaration?.id?.name === entry,
  )?.declaration;
  if (!fn?.body) throw new Error(`Missing route entry ${entry} in ${path}`);
  if (entry === "startServer") {
    for (const helper of ["registerReadiness", "accountRoutes"]) {
      if (!calls(fn.body).some(({ callee }) => callee.name === helper))
        throw new Error(`Missing Fastify registration: ${helper}`);
    }
  }
  const rows = [];
  if (entry === "accountRoutes") {
    for (const node of body) {
      if (["record", "bearer"].includes(node.id?.name))
        handlers.push(slice(node));
    }
  }
  // Retain the enclosing statement: prefixes, conditional mounts and optional
  // callbacks can change the API without changing the route's literal path.
  for (const statement of fn.body.body) {
    const registers = calls(statement).some(
      ({ callee }) =>
        ["registerReadiness", "accountRoutes"].includes(callee.name) ||
        (["app", "account"].includes(callee.object?.name) &&
          (methods.test(callee.property.name ?? callee.property.value) ||
            ["addHook", "setErrorHandler"].includes(callee.property.name))),
    );
    if (registers) handlers.push(slice(statement));
  }
  for (const call of calls(fn.body)) {
    const { callee, arguments: args } = call;
    if (
      callee.type !== "MemberExpression" ||
      !["app", "account"].includes(callee.object.name)
    )
      continue;
    const method = callee.property.name ?? callee.property.value;
    if (method === "route" || !method)
      throw new Error(`Unsupported Fastify registration in ${path}`);
    if (!methods.test(method)) continue;
    const [url] = args;
    if (
      url?.type !== "Literal" ||
      typeof url.value !== "string" ||
      !url.value.startsWith("/")
    ) {
      throw new Error(`Expected a literal route path in ${path}`);
    }
    const transport = routeTransport(args, path);
    const { auth, statuses } = httpDetails(call, slice, transport);
    rows.push(
      `| ${method.toUpperCase()} | \`${url.value}\` | ${transport} | ${auth} | ${statuses} | [${entry}](../${path}) |`,
    );
  }
  if (!rows.length) throw new Error(`No routes found in ${path}`);
  return rows;
}

const rows = [
  ...routeRows("server.ts", "startServer"),
  ...routeRows("readiness.ts", "registerReadiness"),
  ...routeRows("account/routes.ts", "accountRoutes"),
];

function exported(path, names) {
  const { body, slice } = source(path);
  return names
    .map((name) => {
      const node = body.find(
        ({ declaration: d, type }) =>
          type === "ExportNamedDeclaration" &&
          (d?.id?.name === name ||
            d?.declarations?.some((item) => item.id.name === name)),
      );
      if (!node)
        throw new Error(`Missing exported wire declaration ${name} in ${path}`);
      return slice(node);
    })
    .join("\n\n");
}

const protocolPath = `${server}/protocol.ts`;
const wire = exported(protocolPath, [
  "PROTOCOL_VERSION",
  "HEARTBEAT_MS",
  "Versioned",
  "ClientMessage",
  "ServerMessage",
  "RoomPlayer",
  "Deadline",
  "ErrorCode",
]);
const engine = "packages/engine/src";
const payloads = exported(`${engine}/types.ts`, [
  "PlayerId",
  "GameOptions",
  "CountryStack",
  "Phase",
  "Effect",
  "Action",
  "Play",
  "LogEntry",
  "PlayerView",
]);
const ids = exported(`${engine}/cards.ts`, ["CardId", "CountryId", "PerkId"]);

const flowPath = `${server}/account/flows.ts`;
const accountTypes = exported(flowPath, [
  "providers",
  "Provider",
  "isProvider",
  "Session",
]);
function flowExcerpts() {
  const { body, slice } = source(flowPath);
  const proof = body.find((node) =>
    node.declarations?.some((item) => item.id.name === "proof"),
  );
  if (!proof) throw new Error(`Missing account proof validator in ${flowPath}`);
  const fn = body.find(
    (node) => node.declaration?.id?.name === "accountFlows",
  ).declaration;
  const methods = fn.body.body.find((node) => node.type === "ReturnStatement")
    .argument.properties;
  const excerpts = ["status", "begin", "callback", "redeem"]
    .map((name) => {
      const method = methods.find((prop) => prop.key.name === name);
      if (!method)
        throw new Error(`Missing account flow ${name} in ${flowPath}`);
      const lines = [`// ${name}`];
      // Keep input bindings, auth/validation guards and return paths in source order.
      const parts = [...nodes(method.value.body)].sort(
        (a, b) => a.range[0] - b.range[0],
      );
      for (const node of parts) {
        if (
          node.type === "VariableDeclaration" &&
          /\b(body|token)\b/.test(slice(node))
        )
          lines.push(slice(node));
        if (node.type === "IfStatement") {
          lines.push(`// Guard: ${slice(node.test)}`);
        }
        if (node.type === "AssignmentExpression" && node.left.name === "result")
          lines.push(`// Possible result: ${slice(node.right)}`);
        if (node.type === "ReturnStatement" && node.argument)
          lines.push(slice(node));
      }
      return lines.join("\n");
    })
    .join("\n\n");
  return `${slice(proof)}\n\n${excerpts}`;
}

function restoredSession() {
  const { body, slice } = source(`${server}/db.ts`);
  const store = body.find(
    (node) => node.declaration?.id?.name === "identityStore",
  )?.declaration;
  const restore = nodes(store).find(
    (node) => node.type === "Property" && node.key.name === "restore",
  );
  if (!restore) throw new Error("Missing session restore implementation");
  return nodes(restore)
    .filter((node) => node.type === "ReturnStatement")
    .map(slice)
    .toArray()
    .join("\n");
}

const markdown = `<!-- Generated by ${script}; do not edit. -->
# Monop API reference

Regenerate from the repository root with \`${script}\`. Check for drift with the same command plus \`--check\`.

## HTTP and WebSocket entry points

Explicit Fastify registrations in the room server and its readiness and account helpers. The table covers the app, provider callback, and operator-facing readiness surfaces; it does not imply a deployed host or enabled sign-in providers.

| Method | Path | Transport | Reads bearer? | Handler status | Registration |
| --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

“Reads bearer” means the handler calls the bearer parser, not that every request requires a token. Account status accepts anonymous requests; deleting an account requires its token, and linking checks the owner at begin and redeem. See [account setup](account.md).

## HTTP requests and replies

Literal handlers and the shared account error handler show the request sources, status branches, redirects and response bodies. This is not OpenAPI: implicit Fastify routes and provider contracts are excluded. Update the generator for new registration modules, prefixes or dynamic handlers.

\`\`\`ts
${handlers.join("\n\n")}
\`\`\`

### Account payloads

Selected [flow](../${flowPath}) declarations, input fields, guard conditions and results (not executable code). The callback consumes the query as its body argument. Restoring returns a \`Session\`.

\`\`\`ts
${accountTypes}

${flowExcerpts()}

// Session restore return paths (db.ts)
${restoredSession()}
\`\`\`

## Room WebSocket messages

Both peers send one JSON object per text message, using \`Versioned<ClientMessage>\` or \`Versioned<ServerMessage>\`. Here are the public envelope declarations from the [shared protocol](../${protocolPath}), used by the [server](../${server}/server.ts) and [mobile client encoder/decoder](../packages/app/src/online/session.ts).

\`\`\`ts
${wire}
\`\`\`

### Nested payloads

[Engine declarations](../${engine}/types.ts) for intents and player views, including [ID types](../${engine}/cards.ts). Catalog values, transport limits, gameplay rules and runtime validation are outside this source check. It does not start the server or prove compatibility on a live connection.

\`\`\`ts
${ids}

${payloads}
\`\`\`
`;

const args = process.argv.slice(2);
const output = resolve(root, target);
if (args.length === 0) {
  writeFileSync(output, markdown);
} else if (args.length === 1 && args[0] === "--check") {
  if (readFileSync(output, "utf8") !== markdown) {
    console.error(`${target} is stale; run ${script}`);
    process.exitCode = 1;
  } else console.log(`${target} is current`);
} else {
  console.error(`Usage: ${script} [--check]`);
  process.exitCode = 1;
}
