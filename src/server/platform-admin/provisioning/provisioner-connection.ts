import "server-only";
import { closeJobPool } from "./job-pools.ts";
import { withJobTransaction } from "./provisioning-database.ts";

export async function checkProvisionerConnection(): Promise<void> {
  await withJobTransaction("provisioner", async () => {}, "read");
}

export async function closeProvisionerConnection(): Promise<void> {
  await closeJobPool("provisioner");
}
