import { createHash } from "node:crypto";
import {
  blankMaster,
  masterError,
} from "../../src/features/master-data/master-domain.ts";
import { parseSettingsMaster } from "../../src/server/settings-postgres.ts";

// Independent fixture source snapshots. Ownership decisions are keyed by provenance,
// never inferred from names, IDs, site codes or document prefixes.
export function fixtures(a, b) {
  const source = [];
  const mapping = new Map();
  function add(
    ref,
    factory,
    id,
    kind,
    code,
    name,
    parentId = "",
    active = true,
  ) {
    const payload = {
      ...blankMaster(kind, id),
      code,
      name,
      parentId,
      active,
      aliases: ["old-" + id],
    };
    source.push({
      ref,
      id,
      kind,
      code,
      payload,
      version: "9007199254740993",
      updated_at: "2026-01-01T00:00:00Z",
    });
    if (factory) mapping.set(ref, { factory, proof: "fixture-review-" + ref });
  }
  add("01", a, "s1", "sites", "SITE", "North");
  add("02", b, "s2", "sites", "SITE", "South");
  add("03", a, "s3", "sites", "OLD", "Closed", "", false);
  add("04", a, "w1", "warehouses", "MAIN", "Rice", "s1");
  add("05", b, "w2", "warehouses", "MAIN", "Barley", "s2");
  add("06", a, "w3", "warehouses", "OPEN", "No site");
  add("07", a, "w4", "warehouses", "HIST", "Historical", "s3", false);
  add("08", b, "w5", "warehouses", "B2", "South branch", "s2");
  add("09", null, "w6", "warehouses", "UNK", "Unknown", "s1");
  add("10", a, "w7", "warehouses", "BAD", "Missing", "absent");
  add("11", a, "w8", "warehouses", "BAD2", "Wrong type", "w1");
  add("12", a, "w9", "warehouses", "BAD3", "Other factory", "s2");
  add("13", a, "w10", "warehouses", "dup", "First");
  add("14", a, "w11", "warehouses", "DUP", "Second");
  add("15", a, "w12", "warehouses", "BAD4", "Invalid payload");
  source.at(-1).payload.active = "true";
  return { source, mapping };
}

export function reconcile({ source, mapping }, approved) {
  const valid = [],
    unmapped = [],
    duplicates = [],
    invalidReferences = [],
    payloadErrors = [],
    candidates = [];
  for (const row of source) {
    const decision = mapping.get(row.ref);
    if (!decision?.proof || !approved.has(decision.factory)) {
      unmapped.push(row.ref);
      continue;
    }
    try {
      const p = parseSettingsMaster(row.payload);
      if (
        p.id !== row.id ||
        p.kind !== row.kind ||
        p.code !== row.code ||
        !["sites", "warehouses"].includes(p.kind) ||
        !/^[1-9]\d*$/.test(row.version) ||
        BigInt(row.version) > 9223372036854775807n ||
        masterError(
          { rows: [], used: [], personnel: [] },
          { ...p, parentId: "" },
        )
      )
        throw Error("Invalid snapshot");
      candidates.push({ ...row, factory: decision.factory });
    } catch {
      payloadErrors.push(row.ref);
    }
  }
  const unique = candidates.filter((r) => {
    const conflict = candidates.some(
      (x) =>
        x !== r &&
        (x.ref === r.ref ||
          (x.factory === r.factory &&
            (x.id === r.id ||
              (x.kind === r.kind &&
                (x.code.trim().toUpperCase() === r.code.trim().toUpperCase() ||
                  [x.payload.name, ...x.payload.aliases].some(
                    (name) =>
                      name.trim().toLowerCase() ===
                      r.payload.name.trim().toLowerCase(),
                  )))))),
    );
    if (conflict) duplicates.push(r.ref);
    return !conflict;
  });
  for (const r of unique) {
    const parent = r.payload.parentId;
    // Preserve existing historical links to inactive sites only for unchanged source snapshots.
    if (
      parent &&
      (r.kind !== "warehouses" ||
        !unique.some(
          (s) =>
            s.factory === r.factory &&
            s.kind === "sites" &&
            s.id === parent &&
            !s.payload.parentId,
        ))
    ) {
      invalidReferences.push(r.ref);
      continue;
    }
    valid.push(r);
  }
  return {
    valid,
    report: {
      source: source.length,
      validMappings: valid.length,
      unmapped,
      duplicates,
      invalidReferences,
      payloadErrors,
      expectedTarget: valid.length,
    },
  };
}

// Capture these fields when an owner reviews a snapshot, never regenerate approvals during import.
export function snapshotIdentity(row) {
  return {
    sourceId: row.id,
    sourceKind: row.kind,
    sourceCode: row.code,
    sourceVersion: row.version,
    parentSiteId: row.payload?.parentId,
    sourceHash: createHash("sha256")
      .update(
        JSON.stringify(row, (_, value) =>
          value && typeof value === "object" && !Array.isArray(value)
            ? Object.fromEntries(
                Object.keys(value)
                  .sort()
                  .map((k) => [k, value[k]]),
              )
            : value,
        ),
      )
      .digest("hex"),
  };
}

export async function reconcileApproved(db, source, approvals) {
  const registry = new Map(
    (
      await db.query(
        "SELECT f.id,c.id AS company FROM foliar_fertilizer.factories f JOIN foliar_fertilizer.companies c ON f.company_id=c.id",
      )
    ).rows.map((r) => [r.id, r.company]),
  );
  const mapping = new Map(),
    changed = [],
    invalidOwner = [],
    missingSource = [];
  const refs = new Set(source.map((row) => row.ref));
  for (const decision of approvals)
    if (!refs.has(decision.ref)) missingSource.push(decision.ref);
  const accepted = source.filter((row) => {
    const matches = approvals.filter((d) => d.ref === row.ref);
    if (!matches.length) return true;
    const [d] = matches;
    if (
      matches.length !== 1 ||
      !registry.has(d.factory) ||
      registry.get(d.factory) !== d.company ||
      d.approved !== true ||
      ![d.proof, d.reviewer, d.reviewedAt].every(
        (v) => typeof v === "string" && v.trim(),
      ) ||
      !Number.isFinite(Date.parse(d.reviewedAt))
    ) {
      invalidOwner.push(row.ref);
      return false;
    }
    if (
      Object.entries(snapshotIdentity(row)).some(
        ([key, value]) => value !== d[key],
      )
    ) {
      changed.push(row.ref);
      return false;
    }
    mapping.set(row.ref, d);
    return true;
  });
  const result = reconcile({ source: accepted, mapping }, registry);
  return {
    ...result,
    report: {
      ...result.report,
      source: source.length,
      changed,
      invalidOwner,
      missingSource,
    },
  };
}
