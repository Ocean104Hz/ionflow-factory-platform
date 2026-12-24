
import targets from "../config/factory-targets.json" with {
  type: "json",
};

function requiredEnv(name, env) {
  const value = env[name];

  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function validateIdentifier(value, name) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(value)) {
    throw new Error(`Invalid database identifier: ${name}`);
  }

  return value;
}

export function getFactoryDbConfig({
  owner = false,
  env = process.env,
} = {}) {
  const database = validateIdentifier(
    requiredEnv("FACTORY_DB_NAME", env),
    "FACTORY_DB_NAME",
  );

  const schema = validateIdentifier(
    requiredEnv("FACTORY_DB_SCHEMA", env),
    "FACTORY_DB_SCHEMA",
  );

  const appUser = validateIdentifier(
    requiredEnv("FACTORY_DB_USER", env),
    "FACTORY_DB_USER",
  );

  const matches = targets.filter(
    (target) =>
      target.database === database &&
      target.schema === schema,
  );

  if (matches.length !== 1) {
    throw new Error(
      "Unauthorized or ambiguous factory database target"
    );
  }

  const target = matches[0];

  if (appUser !== target.appUser) {
    throw new Error("Unauthorized factory application role");
  }

  const user = owner
    ? validateIdentifier(
        requiredEnv("FACTORY_DB_OWNER", env),
        "FACTORY_DB_OWNER",
      )
    : appUser;

  if (owner && user !== target.owner) {
    throw new Error("Unauthorized factory owner role");
  }

  if (env.NODE_ENV === "production") {
    throw new Error(
      "Database scripts require a local proxy connection"
    );
  }

  const host = requiredEnv("FACTORY_DB_HOST", env);
  const rawPort = requiredEnv("FACTORY_DB_PORT", env);
  const port = Number(rawPort);

  if (
    host !== target.localHost ||
    rawPort !== String(target.localPort) ||
    port !== target.localPort
  ) {
    throw new Error(
      "Unauthorized factory database host or port"
    );
  }

  const password = requiredEnv(
    owner
      ? "FACTORY_DB_OWNER_PASSWORD"
      : "FACTORY_DB_PASSWORD",
    env,
  );

  if (password.includes("\0")) {
    throw new Error("Invalid database password");
  }

  return {
    schema,
    appUser,
    connection: {
      host,
      port,
      database,
      user,
      password,
      ssl: false,
    },
  };
}

export function quoteIdentifier(value) {
  return `"${validateIdentifier(value, "SQL identifier")}"`;
}
