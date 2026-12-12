import "server-only";

import {
  WIP_MASTER_ITEMS,
  getWipItemDisplayName,
  type WipItemId,
} from "../../features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import type { ReadOnlyQueries } from "../database/database.ts";

/**
 * Report-code mapping confirmed for the eight active WIP items.
 * Imported snapshot IDs are not live stock IDs or approved opening balances.
 */
const WIP_STOCK_CODE_HINTS: Readonly<
  Record<(typeof WIP_MASTER_ITEMS)[number]["id"], string>
> = {
  "wip-12": "WIP-LQO-001",
  "wip-03": "WIP-LQO-003",
  "wip-04": "WIP-LQO-005",
  "wip-05": "WIP-LQO-004",
  "wip-06": "WIP-LQO-002",
  "wip-07": "WIP-LQO-006",
  "wip-13": "WIP-LQO-007",
  "wip-14": "WIP-PDAM-01",
};

export type WipStockSnapshotReference = Readonly<{
  code_new: string;
  code_old: string | null;
  name: string;
  stock_unit: string;
  snapshot_item_ids: readonly string[];
}>;

export type WipStockMappingStatus =
  | "PENDING_CONFIRMATION"
  | "NOT_FOUND"
  | "CONFLICT";

export type WipStockMappingCandidate = Readonly<{
  wip_item_id: WipItemId;
  wip_name: string;
  suggested_code: string | null;
  status: WipStockMappingStatus;
  candidates: readonly WipStockSnapshotReference[];
}>;

function readSnapshotReference(
  row: Record<string, unknown>,
): WipStockSnapshotReference {
  const codeNew = row.code_new;
  const codeOld = row.code_old;
  const name = row.name;
  const stockUnit = row.stock_unit;
  const snapshotItemIds: unknown = row.snapshot_item_ids;

  if (
    typeof codeNew !== "string" ||
    !codeNew.trim() ||
    (codeOld !== null && typeof codeOld !== "string") ||
    typeof name !== "string" ||
    !name.trim() ||
    typeof stockUnit !== "string" ||
    !Array.isArray(snapshotItemIds) ||
    snapshotItemIds.length === 0 ||
    !snapshotItemIds.every(
      (id: unknown): id is string =>
        typeof id === "string" && /^[1-9]\d*$/.test(id),
    )
  ) {
    throw new Error("WIP_STOCK_MAPPING_INVALID_SNAPSHOT");
  }

  return {
    code_new: codeNew,
    code_old: codeOld,
    name,
    stock_unit: stockUnit,
    snapshot_item_ids: snapshotItemIds,
  };
}

function normalizeName(value: string): string {
  return value.normalize("NFC").trim().toLocaleLowerCase("th-TH");
}

/** Read only: discover the source items from every confirmed Excel period. */
export async function readWipStockSnapshotReferences(
  db: ReadOnlyQueries,
): Promise<WipStockSnapshotReference[]> {
  const rows = await db.query(
    `SELECT
       i.item_code AS code_new,
       i.legacy_code AS code_old,
       l.source_data ->> 'item_name' AS name,
       i.stock_unit,
       array_agg(DISTINCT i.id::text ORDER BY i.id::text) AS snapshot_item_ids
     FROM foliar_fertilizer.m_stock_items AS i
     JOIN foliar_fertilizer.r_stock_document_lines AS l
       ON l.item_id = i.id
     JOIN foliar_fertilizer.m_stock_documents AS d
       ON d.id = l.document_id
     WHERE i.item_type = 'WIP'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
       AND d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED'
       AND d.source_group_code IN ('stock_wip_ff_year', 'stock_wip_ff_month')
     GROUP BY i.item_code, i.legacy_code,
       l.source_data ->> 'item_name', i.stock_unit
     ORDER BY code_new, name, code_old, i.stock_unit`,
  );

  return rows.map(readSnapshotReference);
}

/** Match exact names and explicit code hints; never resolve an identity here. */
export function getWipStockMappingCandidates(
  references: readonly WipStockSnapshotReference[],
): WipStockMappingCandidate[] {
  const matches = WIP_MASTER_ITEMS.map((item) => {
    const name = item.name ?? "";
    const suggestedCode = WIP_STOCK_CODE_HINTS[item.id];
    const matchedCodes = new Set(
      references
        .filter(
          (reference) =>
            reference.code_new.trim() === suggestedCode ||
            (name.length > 0 &&
              normalizeName(reference.name) === normalizeName(name)),
        )
        .map((reference) => reference.code_new.trim()),
    );

    // Retain all variants of a matched code so conflicting names/units
    // cannot be hidden by taking the first snapshot row.
    const candidates = references.filter((reference) =>
      matchedCodes.has(reference.code_new.trim()),
    );

    return {
      wip_item_id: item.id,
      wip_name: getWipItemDisplayName(item.id),
      suggested_code: suggestedCode,
      matchedCodes,
      candidates,
    };
  });

  const codeClaims = new Map<string, number>();
  for (const match of matches) {
    for (const code of match.matchedCodes) {
      codeClaims.set(code, (codeClaims.get(code) ?? 0) + 1);
    }
  }

  return matches.map((match): WipStockMappingCandidate => {
    const hasSharedCode = [...match.matchedCodes].some(
      (code) => (codeClaims.get(code) ?? 0) > 1,
    );
    const status: WipStockMappingStatus =
      match.candidates.length === 0
        ? "NOT_FOUND"
        : match.candidates.length > 1 || hasSharedCode
          ? "CONFLICT"
          : "PENDING_CONFIRMATION";

    return {
      wip_item_id: match.wip_item_id,
      wip_name: match.wip_name,
      suggested_code: match.suggested_code,
      status,
      candidates: match.candidates,
    };
  });
}

export async function readWipStockMappingCandidates(
  db: ReadOnlyQueries,
): Promise<WipStockMappingCandidate[]> {
  return getWipStockMappingCandidates(
    await readWipStockSnapshotReferences(db),
  );
}
