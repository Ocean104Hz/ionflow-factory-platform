// Offline renderer only. Never call gcloud, read .env.local or execute a Job.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const project = "ionflow-foliar-fertilizer";
const region = "asia-southeast3";
const jobId = "ionflow-factory-provisioner";
const image = `${region}-docker.pkg.dev/${project}/factory-platform-images/${jobId}`;
const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
const inputs = {
  IMAGE_DIGEST: /^[a-f0-9]{64}$/,
  PROVISIONING_DB_PASSWORD_VERSION: /^[1-9][0-9]{0,18}$/,
  SCHEMA_PROVISIONER_DB_PASSWORD_VERSION: /^[1-9][0-9]{0,18}$/,
  FACTORY_HUB_CALLER_PROJECT: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
  FACTORY_EVENT_CALLER_PROJECT: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
};

export function provisioningArgs(values) {
  const includeHub = values.FACTORY_HUB_CALLER_PROJECT !== undefined || values.FACTORY_EVENT_CALLER_PROJECT !== undefined;
  const keys = Object.keys(inputs).filter(key => includeHub || !key.endsWith("_CALLER_PROJECT"));
  const invalid = keys.filter(key =>
    typeof values[key] !== "string" || !inputs[key].test(values[key]));
  if (invalid.length) throw new Error("Missing or invalid metadata: " + invalid.join(", "));
  if (includeHub && values.FACTORY_HUB_CALLER_PROJECT === values.FACTORY_EVENT_CALLER_PROJECT)
    throw new Error("Separate Hub and event caller projects required");

  const replacements = {
    FACTORY_PROJECT: project,
    REGION: region,
    PROVISIONING_SERVICE_ACCOUNT: `factory-provisioner@${project}.iam.gserviceaccount.com`,
    IMAGE_URI: image,
    FACTORY_PLATFORM_ORIGIN: "https://ionflow-factory-platform-290053598029.asia-southeast3.run.app",
    FACTORY_SALES_HUB_ORIGIN: "https://ionflow-sales-hub-1046693572804.asia-southeast3.run.app",
    FACTORY_RUNTIME_SECRET_PROJECT_NUMBER: "617077720920",
    FACTORY_STORAGE_PROJECT_NUMBER: "290053598029",
    FACTORY_PRIVATE_BUCKET: "ionflow-foliar-fertilizer-images",
    PROVISIONING_DB_PASSWORD_SECRET_ID: "ionflow-provisioning-db-password",
    SCHEMA_PROVISIONER_DB_PASSWORD_SECRET_ID: "ionflow-schema-provisioner-db-password",
    ...Object.fromEntries(Object.keys(inputs).map(key => [key, values[key]])),
  };
  const source = readFileSync(new URL("../../deploy/jobs/provisioning.job.json", import.meta.url), "utf8");
  const job = JSON.parse(source.replace(/__([A-Z_]+)__/g, (_, key) => {
    if (!Object.hasOwn(replacements, key)) throw new Error("Unknown template input: " + key);
    return replacements[key];
  }));
  const task = job.template.template;
  const [container] = task.containers;
  if (!includeHub) {
    const hub = new Set(["FACTORY_HUB_CALLER_PROJECT", "FACTORY_EVENT_CALLER_PROJECT", "FACTORY_PLATFORM_ORIGIN", "FACTORY_SALES_HUB_ORIGIN"]);
    container.env = container.env.filter(entry => !hub.has(entry.name));
  }
  if (job.name !== `projects/${project}/locations/${region}/jobs/${jobId}` ||
      job.template.taskCount !== 1 || job.template.parallelism !== 1 ||
      task.maxRetries !== 0 || task.timeout !== "600s" ||
      task.serviceAccount !== replacements.PROVISIONING_SERVICE_ACCOUNT ||
      task.containers.length !== 1 || container.image !== image + "@sha256:" + values.IMAGE_DIGEST ||
      task.volumes.length !== 1 || task.volumes[0].cloudSqlInstance.instances.join() !== instance ||
      container.volumeMounts[0].mountPath !== "/cloudsql" ||
      container.resources.limits.cpu !== "1" || container.resources.limits.memory !== "512Mi")
    throw new Error("Unexpected provisioning task configuration");

  const env = new Map(), refs = new Map();
  for (const {name, value, valueSource} of container.env) {
    if (env.has(name) || refs.has(name)) throw new Error("Duplicate environment variable");
    if (["PROVISIONING_DB_PASSWORD", "SCHEMA_PROVISIONER_DB_PASSWORD"].includes(name)) {
      const ref = valueSource?.secretKeyRef;
      if (value !== undefined || ref?.secret !== replacements[name + "_SECRET_ID"] ||
          ref.version !== values[name + "_VERSION"]) throw new Error("Invalid Job secret reference");
      refs.set(name, ref.secret + ":" + ref.version);
    } else {
      if (!/^(?:FACTORY_(?:PROVISIONING_ENABLED|SERVICES_ENABLED|PLATFORM_ORIGIN|SALES_HUB_ORIGIN|HUB_CALLER_PROJECT|EVENT_CALLER_PROJECT|RUNTIME_SECRET_PROJECT_NUMBER|STORAGE_PROJECT_NUMBER|PRIVATE_BUCKET)|FIREBASE_PROJECT_ID|(?:PROVISIONING|SCHEMA_PROVISIONER)_DB_(?:USER|HOST|PORT|NAME|INSTANCE_CONNECTION_NAME))$/.test(name) ||
          valueSource || typeof value !== "string" || !value || /[,\s]/.test(value))
        throw new Error("Invalid plain environment variable");
      env.set(name, value);
    }
  }
  if (refs.size !== 2 || env.size !== (includeHub ? 20 : 16) || env.get("FIREBASE_PROJECT_ID") !== "ionflow-central-identity" ||
      env.get("FACTORY_SERVICES_ENABLED") !== "false" ||
      env.get("FACTORY_PROVISIONING_ENABLED") !== "false") throw new Error("Unsafe Job defaults");
  for (const [prefix, login] of [
    ["PROVISIONING_DB_", "platform_provisioning_worker_login"],
    ["SCHEMA_PROVISIONER_DB_", "platform_schema_provisioner_login"],
  ]) {
    if (env.get(prefix + "USER") !== login || env.get(prefix + "HOST") !== "/cloudsql/" + instance ||
        env.get(prefix + "INSTANCE_CONNECTION_NAME") !== instance || env.get(prefix + "NAME") !== "production" ||
        env.get(prefix + "PORT") !== "5432") throw new Error("Unexpected database target");
  }
  const pairs = map => [...map].map(([k,v]) => k + "=" + v).join(",");
  return [
    "run", "jobs", "create", jobId, "--project=" + project, "--region=" + region,
    "--service-account=" + task.serviceAccount, "--image=" + container.image,
    "--tasks=1", "--parallelism=1", "--max-retries=0", "--task-timeout=" + task.timeout,
    "--cpu=1", "--memory=512Mi", "--set-cloudsql-instances=" + instance,
    "--set-env-vars=" + pairs(env), "--set-secrets=" + pairs(refs),
  ];
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(JSON.stringify(provisioningArgs(process.env)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
