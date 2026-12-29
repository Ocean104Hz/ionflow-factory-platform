// Stable reason codes for server logs. Never returns the error message: it can
// carry submitted values, SQL or connection details.
export function failureReason(error: unknown): string {
  const source: { code?: unknown; message?: unknown } =
    typeof error === "object" && error !== null ? error : {};
  const message = typeof source.message === "string" ? source.message : "";
  if (typeof source.code === "string" && /^[A-Z0-9_]{3,60}$/.test(source.code)) {
    // A missing table, column or grant is only fixable when the log names it. Identifiers only.
    const name = /^(?:relation|column|permission denied for (?:table|schema|sequence)) "?([a-z_][a-z0-9_.]{0,120})"?(?: does not exist)?$/.exec(message)?.[1];
    return name && ["42P01", "42703", "42501"].includes(source.code) ? `${source.code} ${name}` : source.code;
  }
  if (/exceeded when trying to connect|due to connection timeout|^timeout expired$/i.test(message)) return "DB_CONNECT_TIMEOUT";
  if (/^query read timeout$/i.test(message)) return "DB_QUERY_TIMEOUT";
  if (/^connection terminated/i.test(message)) return "DB_CONNECTION_LOST";
  return "UNEXPECTED";
}
