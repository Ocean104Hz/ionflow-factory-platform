// One provisioning claim, Hub link or suspended factory rotation per execution.
async function main() {
  if (
    process.env.FACTORY_PROVISIONING_ENABLED !== "true" ||
    process.env.FACTORY_SERVICES_ENABLED !== "true"
  ) {
    console.log(
      JSON.stringify({ job: "factory-provisioning", status: "DISABLED" }),
    );
    return;
  }
  if (
    !process.env.CLOUD_RUN_JOB ||
    process.env.K_SERVICE ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.PLATFORM_DB_PASSWORD ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST
  )
    throw new Error("INVALID_JOB_ENVIRONMENT");
  const { closeJobPool } = await import(
    "../src/server/platform-admin/provisioning/job-pools.ts"
  );
  try {
    const args = process.argv.slice(2);
    if (args[0] === "--connect-hub") {
      if (args.length !== 3 || !args.slice(1).every(value =>
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)))
        throw new Error("INVALID_ARGUMENTS");
      const { connectFactoryHub } = await import(
        "../src/server/platform-admin/provisioning/factory-services.ts"
      );
      const status = await connectFactoryHub(args[1], args[2]);
      console.log(JSON.stringify({ job: "factory-hub-link", factoryId: args[1], status }));
      return;
    }
    if (args.length) {
      if (
        args.length !== 3 ||
        args[0] !== "--rotate-runtime" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(args[1]) ||
        !/^[1-9][0-9]{0,18}$/.test(args[2])
      )
        throw new Error("INVALID_ARGUMENTS");
      const { rotateRuntime } = await import(
        "../src/server/platform-admin/provisioning/rotate-runtime.ts"
      );
      const status = await rotateRuntime(args[1], args[2]);
      console.log(
        JSON.stringify({ job: "factory-rotation", factoryId: args[1], status }),
      );
      return;
    }
    const { runProvisioningWorker } = await import(
      "../src/server/platform-admin/provisioning/provisioning-worker.ts"
    );
    const result = await runProvisioningWorker();
    console.log(JSON.stringify({ job: "factory-provisioning", ...result }));
    if (
      ["BLOCKED", "FAILED"].includes(result.status) ||
      result.status === "DEFERRED"
    )
      process.exitCode = 1;
  } finally {
    await Promise.all([closeJobPool("worker"), closeJobPool("provisioner")]);
  }
}
main().catch(() => {
  console.error("FACTORY_JOB_FAILED");
  process.exitCode = 1;
});
