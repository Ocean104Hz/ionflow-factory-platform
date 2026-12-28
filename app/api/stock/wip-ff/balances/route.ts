import { connection, NextResponse, type NextRequest } from "next/server";

import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import {
  FactoryAuthError,
  requireFactoryModule,
} from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { BackendError } from "@/src/server/database/config.ts";
import {
  isValidWipDate,
  readWipRegistryMasterItems,
  wipSavedDateKey,
} from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import { readConfiguredWipStockOpening } from "@/src/server/organic-documents.ts";
import { getWipStockMappingCandidates } from "@/src/server/stock/wip-stock-mapping.ts";
import {
  calculateWipStockProjection,
  readWipStockDailyMovements,
  readWipStockDocumentOpeningProjection,
  readWipStockLedgerProjection,
  readWipStockOpeningPreview,
  readWipStockSetup,
  type WipStockProjection,
} from "@/src/server/stock/wip-stock-service.ts";

import type { WipRegistryItem } from "@/src/server/stock/wip-stock-registry.ts";

import { withStockWriteTransaction } from "../../_lib/stock-write-database.ts";

const headers = { "Cache-Control": "no-store" };
const moduleKey = "stock_wip_ff";

const LIVE_STOCK_ERROR_MESSAGE =
  "ไม่สามารถอ่านยอดสต๊อก WIP สะสมได้ กรุณาโหลดใหม่หรือแจ้งผู้ดูแลระบบ";

type DocumentOpeningRequest =
  | Readonly<{ mode: "legacy"; date: string }>
  | Readonly<{ mode: "create"; date: string }>
  | Readonly<{ mode: "edit"; date: string; documentId: string }>;

/** Current closing balance and selected document opening are separate views. */
async function readLiveWipStock(
  asOfDate: string,
  selection: DocumentOpeningRequest,
) {
  const documentDate = selection.date;
  try {
    return await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );

      // Only the write transaction can create the approved opening and ledger.
      // Before activation, preview the fixed approved source for the form only.
      const configuredOpening = await readConfiguredWipStockOpening(db);
      const opening = configuredOpening ?? await readWipStockOpeningPreview(db);
      const currentStarted = asOfDate >= opening.opening_date;
      const documentStarted = documentDate >= opening.opening_date;
      const liveSetupRequired = {
        status: "SETUP_REQUIRED",
        as_of_date: asOfDate,
        projection: null,
      } as const;
      const liveNotStarted = {
        status: "NOT_STARTED",
        as_of_date: asOfDate,
        opening_date: opening.opening_date,
        projection: null,
      } as const;
      const documentNotStarted = {
        status: "NOT_STARTED",
        document_date: documentDate,
        opening_date: opening.opening_date,
        balances: null,
        registry: null,
        same_day_registry_movements: null,
      } as const;

      // The configured service supplies the live DB registry. Only the
      // pre-activation preview may still need legacy report code hints.
      if (
        configuredOpening &&
        (!configuredOpening.registry?.length ||
          !Array.isArray(configuredOpening.registry_initial_movements))
      ) {
        throw new Error("WIP_STOCK_INVALID_REGISTRY");
      }
      const previewCodes = new Map(
        getWipStockMappingCandidates([]).map((item) =>
          [item.wip_item_id, item.suggested_code] as const,
        ),
      );

      function withReportCodes(
        projection: WipStockProjection,
        registeredOnly = false,
      ) {
        const usedCodes = new Set<string>();
        const balances = projection.balances
          .filter((balance) => !registeredOnly ||
            balance.status !== "OPENING_REQUIRED" ||
            balance.stock_item_id !== undefined,
          )
          .map((balance) => {
            const code = balance.code_new ?? (!configuredOpening
              ? previewCodes.get(balance.wip_item_id)
              : undefined);
            if (
              !code || code !== code.trim() || usedCodes.has(code.toUpperCase()) ||
              (registeredOnly &&
                (balance.status !== "CALCULATED" || !balance.stock_item_id))
            ) {
              throw new Error("WIP_STOCK_PROJECTION_CODE_INVALID");
            }
            usedCodes.add(code.toUpperCase());
            return { ...balance, code_new: code };
          });
        return { ...projection, balances };
      }

      // Only persisted ledger movements contribute to live_stock. Never
      // substitute the approved preview or a mutable Excel snapshot here.
      const currentProjection = configuredOpening && currentStarted
        ? await readWipStockLedgerProjection(db, {
            ...configuredOpening,
            through_date: asOfDate,
          })
        : null;
      const liveStock = currentProjection
        ? {
            status: "READY" as const,
            as_of_date: asOfDate,
            projection: withReportCodes(currentProjection, true),
          }
        : configuredOpening ? liveNotStarted : liveSetupRequired;

      if (!documentStarted) {
        return { live_stock: liveStock, document_opening: documentNotStarted };
      }

      // Explicit document-aware requests require the persisted opening.
      // Keep the legacy pre-activation preview for existing callers only.
      if (!configuredOpening && selection.mode !== "legacy") {
        return {
          live_stock: liveStock,
          document_opening: {
            status: "UNAVAILABLE" as const,
            document_date: documentDate,
            balances: null,
            registry: null,
            same_day_registry_movements: null,
            message: "ยังไม่ยืนยันยอดตั้งต้น WIP ในฐานข้อมูล",
          },
        };
      }

      // Source documents provide existence checks, including zero-movement
      // documents. After activation, their amounts do not feed the balance.
      const input = { ...opening, through_date: documentDate };
      const documents = await readWipStockDailyMovements(db, input);
      const sameDayDocuments = documents.filter(
        (entry) => entry.document_date === documentDate,
      );
      const documentExists = sameDayDocuments.length > 0;
      if (
        selection.mode === "edit" &&
        !sameDayDocuments.some((entry) => entry.document_id === selection.documentId)
      ) {
        throw new FactoryAuthError("INVALID_REQUEST", 400);
      }
      if (selection.mode === "legacy" && sameDayDocuments.length > 1) {
        // Do not guess which document an older client wants to edit.
        return {
          live_stock: liveStock,
          document_opening: {
            status: "UNAVAILABLE" as const,
            document_date: documentDate,
            balances: null,
            registry: null,
            same_day_registry_movements: null,
            message: "วันที่นี้มีหลายเอกสาร กรุณาใช้หน้ารับ-จ่าย WIP ฉบับล่าสุด",
          },
        };
      }

      // A NEW document is appended after all existing documents for its date.
      // An EDIT reads only the verified prefix before the selected document.
      // The legacy request retains the old pre-document balance on single days.
      const before = withReportCodes(
        !configuredOpening
          ? calculateWipStockProjection(
              input,
              documents.filter((entry) => entry.document_date < documentDate),
            )
          : selection.mode === "create"
            ? documentDate === asOfDate && currentProjection
              ? currentProjection
              : await readWipStockLedgerProjection(db, input)
            : await readWipStockDocumentOpeningProjection(
                db,
                input,
                selection.mode === "edit" ? selection.documentId : undefined,
              ),
      );

      // These are separate, already posted quantities, NOT input defaults
      // for received/issued/transferred fields. The same read-only transaction
      // verified them when reading the configured opening. Preserve all eight
      // fields, the item identity, and the exact date for the client.
      const sameDayRegistryMovements = configuredOpening
        ? configuredOpening.registry_initial_movements?.filter(
            (entry) => entry.date === documentDate,
          ) ?? []
        : null;

      // Keep the old balances array for the transitional client, including
      // unconfirmed legacy placeholders. New forms use only this DB registry
      // (not the original opening quantities stored in the registry entries).
      const registry: readonly WipRegistryItem[] | null = configuredOpening
        ? (configuredOpening.registry ?? []).filter(
            (item) => item.opening_date <= documentDate,
          )
        : null;
      if (registry !== null) {
        const master = readWipRegistryMasterItems(registry, documentDate);
        const byId = new Map(before.balances.map((balance) => [balance.wip_item_id, balance]));
        if (!master.length || master.length !== registry.length ||
            master.some((item) => {
              const balance = byId.get(item.id);
              return !balance || balance.status !== "CALCULATED" ||
                balance.closing_balance === null ||
                balance.stock_item_id !== item.stock_item_id ||
                balance.code_new !== item.code_new ||
                balance.wip_name !== item.name || balance.unit !== item.unit ||
                balance.opening_date !== item.opening_date;
            }) || before.balances.some((balance) =>
              balance.status === "CALCULATED" &&
              !master.some((item) => item.id === balance.wip_item_id),
            )) {
          throw new Error("WIP_STOCK_DOCUMENT_REGISTRY_MISMATCH");
        }
      }

      const documentOpening = {
        status: "READY" as const,
        document_date: documentDate,
        opening_date: opening.opening_date,
        document_exists: documentExists,
        // New client metadata is additive; the legacy response is unchanged.
        ...(selection.mode === "legacy" ? {} : {
          mode: selection.mode,
          document_count: sameDayDocuments.length,
          document_id: selection.mode === "edit" ? selection.documentId : null,
        }),
        source: configuredOpening ? "LEDGER" as const : "APPROVED_PREVIEW" as const,
        opening_balance_basis: selection.mode === "create"
          ? "AFTER_EXISTING_DOCUMENTS" as const
          : "BEFORE_ORGANIC_DOCUMENT" as const,
        same_day_registry_movements: sameDayRegistryMovements,
        balances: before.balances.map((balance) => ({
          wip_item_id: balance.wip_item_id,
          wip_name: balance.wip_name,
          code_new: balance.code_new,
          unit: balance.unit,
          status: balance.status,
          stock_item_id: balance.stock_item_id ?? null,
          item_opening_date: balance.opening_date ?? null,
          opening_balance: balance.closing_balance,
        })),
        registry,
      };
      return { live_stock: liveStock, document_opening: documentOpening };
    });
  } catch (error) {
    if (error instanceof FactoryAuthError) throw error;
    // Never disguise a failed preview or ledger read as zero or an Excel balance.
    console.error("WIP_STOCK_PROJECTION_READ_FAILED");
    const message = LIVE_STOCK_ERROR_MESSAGE;
    return {
      live_stock: {
        status: "UNAVAILABLE",
        as_of_date: asOfDate,
        projection: null,
        message,
      },
      document_opening: {
        status: "UNAVAILABLE",
        document_date: documentDate,
        balances: null,
        registry: null,
        same_day_registry_movements: null,
        message,
      },
    } as const;
  }
}

/** Legacy clients may still omit mode and document_date. New requests are strict. */
function readDocumentOpeningRequest(
  request: NextRequest,
  today: string,
): DocumentOpeningRequest {
  const params = request.nextUrl.searchParams;
  if (params.size === 0) return { mode: "legacy", date: today };
  const date = params.get("document_date");
  if (date === null || !isValidWipDate(date)) {
    throw new FactoryAuthError("INVALID_REQUEST", 400);
  }
  const mode = params.get("mode");
  if (params.size === 1 && mode === null) return { mode: "legacy", date };
  if (params.size === 2 && mode === "create") return { mode, date };
  const documentId = params.get("document_id");
  if (
    params.size === 3 && mode === "edit" && documentId !== null &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(documentId)
  ) {
    return { mode, date, documentId: documentId.toLowerCase() };
  }
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

/** Preserve legacy reference data independently from ledger and form balances. */
export async function GET(request: NextRequest) {
  // Let Next defer prerendering before the stock error handler runs.
  await connection();
  try {
    const user = await readCurrentFactoryUser();
    if (!user) {
      throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    }
    requireFactoryModule(user, moduleKey);

    const asOfDate = wipSavedDateKey(new Date().toISOString());
    const selection = readDocumentOpeningRequest(request, asOfDate);

    const setup = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return readWipStockSetup(db);
    });

    const live = await readLiveWipStock(asOfDate, selection);
    return NextResponse.json({ ok: true, ...setup, ...live }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError) {
      return authErrorResponse(error);
    }

    if (error instanceof BackendError) {
      return NextResponse.json(
        {
          ok: false,
          code: "WIP_STOCK_UNAVAILABLE",
          message: "ไม่สามารถอ่านข้อมูล Stock WIP จากฐานข้อมูลได้ในขณะนี้",
        },
        { status: 503, headers },
      );
    }

    console.error("WIP_STOCK_SETUP_READ_FAILED");
    return NextResponse.json(
      {
        ok: false,
        code: "WIP_STOCK_SETUP_READ_FAILED",
        message: "เกิดข้อผิดพลาดในการอ่านข้อมูล Stock WIP",
      },
      { status: 500, headers },
    );
  }
}
