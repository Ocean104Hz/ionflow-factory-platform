import "server-only";
import type { Pool } from "pg";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";

export type CompanyStatus = "ACTIVE" | "INACTIVE";
export type FactoryStatus = CompanyStatus | "DRAFT";

type RegistryEntry<Status> = Readonly<{
  id: string;
  code: string;
  name: string;
  status: Status;
  created_at: Date;
  updated_at: Date;
}>;

export type Company = RegistryEntry<CompanyStatus>;
export type Factory = RegistryEntry<FactoryStatus> & Readonly<{ company_id: string }>;

export function normalizeRegistryCode(input: string): string {
  if (typeof input !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(input.trim())) {
    throw new TypeError("Invalid registry code");
  }
  return input.trim().toUpperCase();
}

function uuid(input: string): string {
  if (typeof input !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input)) {
    throw new TypeError("Invalid registry UUID");
  }
  return input;
}

const companies = "SELECT id, code, name, status, created_at, updated_at FROM foliar_fertilizer.companies";
const factories = "SELECT id, company_id, code, name, status, created_at, updated_at FROM foliar_fertilizer.factories";

// Registry visibility does not grant factory membership or access to business data.
export function factoryRegistry(db: Pick<Pool, "query"> = getFactoryDatabasePool()) {
  async function one<T extends Company | Factory>(sql: string, value: string): Promise<T | null> {
    const result = await db.query<T>(sql, [value]);
    return result.rows[0] ?? null;
  }

  return {
    companyById: (id: string) => one<Company>(companies + " WHERE id = $1::uuid", uuid(id)),
    companyByCode: (code: string) => one<Company>(companies + " WHERE code = $1", normalizeRegistryCode(code)),
    factoryById: (id: string) => one<Factory>(factories + " WHERE id = $1::uuid", uuid(id)),
    factoryByCode: (code: string) => one<Factory>(factories + " WHERE code = $1", normalizeRegistryCode(code)),
    async factoriesByCompany(companyId: string): Promise<readonly Factory[]> {
      const result = await db.query<Factory>(factories + " WHERE company_id = $1::uuid ORDER BY code", [uuid(companyId)]);
      return result.rows;
    },
  };
}
