import type { Configuration } from "./modules.ts";
export function dependencyWarning(
  modules: Configuration["modules"],
  selected: Set<string>,
) {
  const names = new Map(modules.map((m) => [m.key, m.name]));
  for (const m of modules) {
    if (!selected.has(m.key)) continue;
    for (const key of m.dependencies)
      if (
        !selected.has(key) ||
        !modules.some((r) => r.key === key && r.active && r.eligible)
      )
        return m.name + " ต้องเปิด " + (names.get(key) ?? key) + " ด้วย";
  }
  return "";
}
export const timezones = [
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Tokyo",
  "UTC",
];
export type Entry = {
  id: string;
  code: string;
  name: string;
  status: "DRAFT" | "ACTIVE" | "INACTIVE";
  version: string;
  companyId?: string;
  count: number;
};
export type Option = { id: string; name: string };
export type Member = Option & {
  roles: string[];
  active: boolean;
  version: string;
};
export type Assignments = {
  users: Option[];
  roles: Option[];
  members: Member[];
};
export type Settings = {
  timezone: string;
  color: string;
  version: string | null;
};
export type Audit = {
  actor: string;
  type: string;
  target: string;
  time: string;
  action: string;
  before: unknown;
  after: unknown;
};
