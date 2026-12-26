import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import pg from "pg";
// Only for a new disposable cluster. Never read a database URL or use a proxy.
export async function scratchDatabase(t) {
  assert.ok(
    path.isAbsolute(process.env.PG18_BIN),
    "Use an absolute PG18_BIN directory",
  );
  const host = "127.0.0.1";
  const server = createServer();
  await new Promise((resolve, reject) =>
    server.on("error", reject).listen(0, host, resolve),
  );
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  assert.ok(![5432, 5433].includes(port));
  const root = mkdtempSync(path.join(tmpdir(), "factory-sql-"));
  const data = path.join(root, "data");
  const pw = path.join(root, "pw");
  const bin = process.env.PG18_BIN;
  const run = (tool, ...args) =>
    execFileSync(path.join(bin, tool), args, {
      windowsHide: true,
      cwd: root,
      stdio: "ignore",
    });
  let started = false;
  t.after(() => {
    if (started) run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
    // Windows can briefly retain handles after pg_ctl has confirmed shutdown.
    rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  });
  const password = randomBytes(32).toString("hex");
  writeFileSync(pw, password, { mode: 0o600 });
  run(
    "initdb",
    "-D",
    data,
    "-U",
    "audit_root",
    "--auth=scram-sha-256",
    "--pwfile=" + pw,
    "-E",
    "UTF8",
    "--locale=C",
    "--no-sync",
  );
  rmSync(pw);
  const log = path.join(root, "log");
  try {
    run(
      "pg_ctl",
      "-D",
      data,
      "-l",
      log,
      "-w",
      "-o",
      `-h ${host} -p ${port} -c unix_socket_directories=`,
      "start",
    );
  } catch (err) {
    t.diagnostic(readFileSync(log, "utf8"));
    throw err;
  }
  started = true;
  async function connect(database) {
    const client = new pg.Client({
      host,
      port,
      database,
      user: "audit_root",
      password,
      ssl: false,
      connectionTimeoutMillis: 5000,
    });
    await client.connect();
    const {
      rows: [row],
    } = await client.query("SHOW data_directory");
    assert.equal(realpathSync(row.data_directory), realpathSync(data));
    return client;
  }
  const admin = await connect("postgres");
  // Templates check current_database(). This name exists only inside the scratch cluster.
  try {
    await admin.query("CREATE DATABASE production");
  } finally {
    await admin.end();
  }
  const scratch = () => connect("production");
  scratch.pool = (user, password) =>
    new pg.Pool({
      host,
      port,
      database: "production",
      user,
      password,
      ssl: false,
      connectionTimeoutMillis: 5000,
      max: 1,
      options:
        "-c search_path=pg_catalog,pg_temp -c default_transaction_read_only=on",
    });
  return scratch;
}

export function templateSnapshot() {
  const dir = "migrations/factory-template/";
  const { migrations } = JSON.parse(
    readFileSync(dir + "manifest.json", "utf8"),
  );
  const hash = (s) => createHash("sha256").update(s).digest("hex");
  const files = migrations.map(({ file, sha256 }) => {
    assert.match(file, /^\d{4}_[a-z0-9_]+\.up\.sql$/);
    const sql = readFileSync(dir + file, "utf8");
    assert.equal(hash(sql), sha256, file);
    return { file, sql, checksum: hash(sql) };
  });
  // Test snapshot only. This is never an approval for the worker.
  assert.equal(
    hash(JSON.stringify(files.map((f) => [f.file, f.checksum]))),
    "05c18042938f67600cc649eaf64093f4ebef20a0b4ece2ac848542115e256fdd",
  );
  return files;
}
