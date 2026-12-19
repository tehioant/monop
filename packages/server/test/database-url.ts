// Postgres accepts extra hosts and query options that can override the address.
export function testDatabaseUrl(value: string | undefined): string {
  const url = URL.parse(value ?? "");
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    !Number(url.port) ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2 ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Use a disposable PostgreSQL instance on 127.0.0.1 with explicit credentials, port and database, without URL options.",
    );
  }
  return url.href;
}
