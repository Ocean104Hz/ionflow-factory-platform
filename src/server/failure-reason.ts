// Stable reason codes for server logs. Never returns the error message: it can
// carry submitted values, SQL or connection details.
export function failureReason(error: unknown): string {
  const source: { code?: unknown; message?: unknown } =
    typeof error === "object" && error !== null ? error : {};
  if (typeof source.code === "string" && /^[A-Z0-9_]{3,60}$/.test(source.code)) return source.code;
  const message = typeof source.message === "string" ? source.message : "";
  if (/exceeded when trying to connect|due to connection timeout|^timeout expired$/i.test(message)) return "DB_CONNECT_TIMEOUT";
  if (/^query read timeout$/i.test(message)) return "DB_QUERY_TIMEOUT";
  if (/^connection terminated/i.test(message)) return "DB_CONNECTION_LOST";
  return "UNEXPECTED";
}
