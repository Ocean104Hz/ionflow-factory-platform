import { NextResponse, type NextRequest } from "next/server";

import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import {
  FactoryAuthError,
  requireFactoryModule,
} from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { BackendError } from "@/src/server/database/config.ts";
import {
  isValidWipDate,
  wipSavedDateKey,
} from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import { readConfiguredWipStockOpening } from "@/src/server/organic-documents.ts";
import { getWipStockMappingCandidates } from "@/src/server/stock/wip-stock-mapping.ts";
import {
  calculateWipStockProjection,
  readWipStockDailyMovements,
  readWipStockLedgerProjection,
  readWipStockOpeningPreview,
  readWipStockSetup,
  type WipStockProjection,
} from "@/src/server/stock/wip-stock-service.ts";

import { withStockWriteTransaction } from "../../_lib/stock-write-database.ts";

const headers = { "Cache-Control": "no-store" };
const moduleKey = "stock_wip_ff";

const LIVE_STOCK_ERROR_MESSAGE =
  "ไม่สามารถอ่านยอดสต๊อก WIP สะสมได้ กรุณาโหลดใหม่หรือแจ้งผู้ดูแลระบบ";

/** Calendar arithmetic on a validated ISO date, without a local-time shift. */
function previousWipDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Keep the current closing balance separate from the selected day's opening. */
async function readLiveWipStock(asOfDate: string, documentDate: string) {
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
      } as const;

      const codeById = new Map(
        getWipStockMappingCandidates([]).map((item) =>
          [item.wip_item_id, item.suggested_code] as const,
        ),
      );

      function withReportCodes(projection: WipStockProjection) {
        const usedCodes = new Set<string>();
        const balances = projection.balances.map((balance) => {
          const code = codeById.get(balance.wip_item_id);
          if (!code || usedCodes.has(code)) {
            throw new Error("WIP_STOCK_PROJECTION_CODE_INVALID");
          }
          usedCodes.add(code);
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
            projection: withReportCodes(currentProjection),
          }
        : configuredOpening ? liveNotStarted : liveSetupRequired;

      if (!documentStarted) {
        return { live_stock: liveStock, document_opening: documentNotStarted };
      }

      // Source documents provide existence checks, including zero-movement
      // documents. After activation, their amounts do not feed the balance.
      const documents = await readWipStockDailyMovements(db, {
        ...opening,
        through_date: documentDate,
      });
      const documentExists = documents.some(
        (entry) => entry.document_date === documentDate,
      );

      // The first day starts at the approved opening, with no earlier movement.
      // All later days exclude their own movements, even when editing a document.
      let before: WipStockProjection;
      if (documentDate === opening.opening_date) {
        before = calculateWipStockProjection(
          { ...opening, through_date: documentDate },
          [],
        );
      } else {
        const throughDate = previousWipDate(documentDate);
        const input = { ...opening, through_date: throughDate };
        if (configuredOpening) {
          before = currentProjection && throughDate === asOfDate
            ? currentProjection
            : await readWipStockLedgerProjection(db, input);
        } else {
          // Preview only. The first organic write revalidates this source,
          // creates OPENING, and posts the ledger in one transaction.
          before = calculateWipStockProjection(
            input,
            documents.filter((entry) => entry.document_date <= throughDate),
          );
        }
      }

      const documentOpening = {
        status: "READY" as const,
        document_date: documentDate,
        opening_date: opening.opening_date,
        document_exists: documentExists,
        source: configuredOpening ? "LEDGER" as const : "APPROVED_PREVIEW" as const,
        balances: withReportCodes(before).balances.map((balance) => ({
          wip_item_id: balance.wip_item_id,
          wip_name: balance.wip_name,
          code_new: balance.code_new,
          unit: balance.unit,
          status: balance.status,
          opening_balance: balance.closing_balance,
        })),
      };
      return { live_stock: liveStock, document_opening: documentOpening };
    });
  } catch {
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
        message,
      },
    } as const;
  }
}

/** No query parameters is the original contract; document_date is optional. */
function readDocumentDate(request: NextRequest, today: string): string {
  const params = request.nextUrl.searchParams;
  if (params.size === 0) return today;
  const date = params.get("document_date");
  if (params.size !== 1 || date === null || !isValidWipDate(date)) {
    throw new FactoryAuthError("INVALID_REQUEST", 400);
  }
  return date;
}

/** Preserve legacy reference data independently from ledger and form balances. */
export async function GET(request: NextRequest) {
  try {
    const user = await readCurrentFactoryUser();
    if (!user) {
      throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    }
    requireFactoryModule(user, moduleKey);

    const asOfDate = wipSavedDateKey(new Date().toISOString());
    const documentDate = readDocumentDate(request, asOfDate);

    const setup = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return readWipStockSetup(db);
    });

    const live = await readLiveWipStock(asOfDate, documentDate);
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
