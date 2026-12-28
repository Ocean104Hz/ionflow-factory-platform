import {
  PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS,
  blankProductionPendingPackingMovement,
  blankProductionPendingPackingSheet,
  createProductionPendingPackingDailyEntries,
  createProductionPendingPackingYearMonths,
  type ProductionPendingPackingMovementField,
  type ProductionPendingPackingMovementValues,
  type ProductionPendingPackingPeriod,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSheet,
} from "./production_pending_packing_domain";

/* -------------------------------------------------------------------------- */
/* API types                                                                  */
/* -------------------------------------------------------------------------- */

export type PendingPackingReportItem = {
  id: string;
  code_new: string | null;
  code_old: string | null;
  name: string;
  unit: string;
  is_active: boolean;
};

export type PendingPackingReportOpeningBalance = {
  item_id: string;
  opening_balance: string;
};

export type PendingPackingReportMovement = {
  item_id: string;
  movement_date: string;
  movement_type: string;
  quantity: string;
};

export type PendingPackingReportResponse = {
  ok: true;
  opening_date: string;
  period: {
    start_date: string;
    end_date: string;
  };
  items: PendingPackingReportItem[];
  opening_balances: PendingPackingReportOpeningBalance[];
  movements: PendingPackingReportMovement[];
};

/* -------------------------------------------------------------------------- */
/* Movement mapping                                                           */
/* -------------------------------------------------------------------------- */

const movementFieldMap: ReadonlyMap<
  string,
  ProductionPendingPackingMovementField
> = new Map([
  ["RECEIVED", "received"],
  ["USED_FOR_PRODUCTION", "used_for_production"],
  ["USED_FOR_PACKAGING", "used_for_packaging"],
  ["OTHER_ISSUES", "other_issues"],
  ["TRANSFER_KAN_1", "transfer_kan_1"],
  ["TRANSFER_KAN_3", "transfer_kan_3"],
  ["TRANSFER_ICO", "transfer_ico"],
  ["TRANSFER_BIO", "transfer_bio"],
]);

/* -------------------------------------------------------------------------- */
/* Decimal calculation                                                        */
/* -------------------------------------------------------------------------- */

function decimalScale(value: string): number {
  return value.split(".")[1]?.length ?? 0;
}

function decimalToInteger(
  value: string,
  scale: number,
): bigint {
  const normalized = value.trim() || "0";

  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    throw new Error("รูปแบบจำนวนไม่ถูกต้อง");
  }

  const negative = normalized.startsWith("-");

  const unsigned = negative
    ? normalized.slice(1)
    : normalized;

  const [whole, fraction = ""] = unsigned.split(".");

  const integer = BigInt(
    `${whole}${fraction.padEnd(scale, "0")}`,
  );

  return negative ? -integer : integer;
}

function integerToDecimal(
  value: bigint,
  scale: number,
): string {
  const negative = value < BigInt(0);

  const absolute = negative ? -value : value;

  const digits = absolute
    .toString()
    .padStart(scale + 1, "0");

  const sign = negative ? "-" : "";

  if (scale === 0) {
    return `${sign}${digits}`;
  }

  const whole = digits.slice(0, -scale);

  const fraction = digits
    .slice(-scale)
    .replace(/0+$/, "");

  return fraction
    ? `${sign}${whole}.${fraction}`
    : `${sign}${whole}`;
}

function addDecimal(
  left: string,
  right: string,
): string {
  const scale = Math.max(
    decimalScale(left),
    decimalScale(right),
  );

  const result =
    decimalToInteger(left, scale) +
    decimalToInteger(right, scale);

  return integerToDecimal(result, scale);
}

function subtractDecimal(
  left: string,
  right: string,
): string {
  const scale = Math.max(
    decimalScale(left),
    decimalScale(right),
  );

  const result =
    decimalToInteger(left, scale) -
    decimalToInteger(right, scale);

  return integerToDecimal(result, scale);
}

/* -------------------------------------------------------------------------- */
/* Period date range                                                          */
/* -------------------------------------------------------------------------- */

export function getPendingPackingDateRange(
  period: ProductionPendingPackingPeriod,
) {
  const year = period.year_be - 543;

  if (period.view === "YEAR") {
    return {
      start_date: `${year}-01-01`,
      end_date: `${year}-12-31`,
    };
  }

  const month = String(period.month).padStart(2, "0");

  const lastDay = new Date(
    Date.UTC(year, period.month, 0),
  ).getUTCDate();

  return {
    start_date: `${year}-${month}-01`,
    end_date: `${year}-${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

/* -------------------------------------------------------------------------- */
/* API URL                                                                    */
/* -------------------------------------------------------------------------- */

export function getPendingPackingReportUrl(
  period: ProductionPendingPackingPeriod,
): string {
  const range = getPendingPackingDateRange(period);

  const params = new URLSearchParams({
    start_date: range.start_date,
    end_date: range.end_date,
  });

  return `/api/production-pending-packing?${params.toString()}`;
}

/* -------------------------------------------------------------------------- */
/* Movement calculation                                                       */
/* -------------------------------------------------------------------------- */

function addMovement(
  values: ProductionPendingPackingMovementValues,
  field: ProductionPendingPackingMovementField,
  quantity: string,
): void {
  values[field] = addDecimal(
    values[field],
    quantity,
  );
}

function calculateClosingBalance(
  openingBalance: string,
  movements: ProductionPendingPackingMovementValues,
): string {
  let balance = openingBalance || "0";

  for (const field of PRODUCTION_PENDING_PACKING_MOVEMENT_FIELDS) {
    const quantity = movements[field] || "0";

    balance =
      field === "received"
        ? addDecimal(balance, quantity)
        : subtractDecimal(balance, quantity);
  }

  return balance;
}

/* -------------------------------------------------------------------------- */
/* Build report                                                               */
/* -------------------------------------------------------------------------- */

export function buildPendingPackingReport(
  period: ProductionPendingPackingPeriod,
  response: PendingPackingReportResponse,
): ProductionPendingPackingSheet {
  const sheet = blankProductionPendingPackingSheet(period);

  const range = getPendingPackingDateRange(period);

  if (
    response.period.start_date !== range.start_date ||
    response.period.end_date !== range.end_date
  ) {
    throw new Error("งวดข้อมูลจาก API ไม่ตรงกับงวดที่เลือก");
  }

  // ไม่แสดงยอดก่อนวันที่เปิดระบบ
  if (range.end_date < response.opening_date) {
    return sheet;
  }

  const openingBalanceMap = new Map(
    response.opening_balances.map((entry) => [
      entry.item_id,
      entry.opening_balance,
    ]),
  );

  const movementMap = new Map<
    string,
    PendingPackingReportMovement[]
  >();

  for (const movement of response.movements) {
    const current =
      movementMap.get(movement.item_id) ?? [];

    current.push(movement);

    movementMap.set(
      movement.item_id,
      current,
    );
  }

  const rows: ProductionPendingPackingRow[] =
    response.items.map((item, index) => {
      const daily =
        period.view === "MONTH"
          ? createProductionPendingPackingDailyEntries(
              period.year_be,
              period.month,
            )
          : [];

      const yearMonths =
        createProductionPendingPackingYearMonths();

      const movementTotals =
        blankProductionPendingPackingMovement();

      const dailyMap = new Map(
        daily.map((entry) => [
          entry.date,
          entry,
        ]),
      );

      const monthlyMap = new Map(
        yearMonths.map((entry) => [
          Number(entry.month),
          entry,
        ]),
      );

      const movements =
        movementMap.get(item.id) ?? [];

      for (const movement of movements) {
        const field = movementFieldMap.get(
          movement.movement_type,
        );

        if (!field) {
          throw new Error(
            "พบประเภทรายการเคลื่อนไหวที่ไม่รองรับ",
          );
        }

        if (
          movement.movement_date < range.start_date ||
          movement.movement_date > range.end_date
        ) {
          throw new Error(
            "พบรายการเคลื่อนไหวนอกงวดที่เลือก",
          );
        }

        if (!/^\d+(?:\.\d+)?$/.test(movement.quantity)) {
          throw new Error(
            "พบจำนวนรายการเคลื่อนไหวไม่ถูกต้อง",
          );
        }

        // รวมยอดทั้งงวด
        addMovement(
          movementTotals,
          field,
          movement.quantity,
        );

        // รวมยอดรายวัน
        const dailyEntry = dailyMap.get(
          movement.movement_date,
        );

        if (dailyEntry) {
          addMovement(
            dailyEntry.values,
            field,
            movement.quantity,
          );
        }

        // รวมยอดรายเดือน
        const month = Number(
          movement.movement_date.slice(5, 7),
        );

        const monthlyEntry = monthlyMap.get(month);

        if (monthlyEntry) {
          addMovement(
            monthlyEntry.values,
            field,
            movement.quantity,
          );
        }
      }

      const openingBalance = addDecimal(
        openingBalanceMap.get(item.id) ?? "0",
        "0",
      );

      const closingBalance =
        calculateClosingBalance(
          openingBalance,
          movementTotals,
        );

      return {
        item: {
          no: index + 1,
          code_new: item.code_new ?? "",
          code_old: item.code_old,
          name: item.name,
        },

        summary: {
          opening_balance: openingBalance,
          ...movementTotals,
          closing_balance: closingBalance,
        },

        daily,

        year_months: yearMonths,

        remark: "",
      };
    });

  return {
    ...sheet,
    rows,
  };
}