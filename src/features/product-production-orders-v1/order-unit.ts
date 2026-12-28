const litreNames = ["ลิตร", "ล.", "ล", "l", "lt", "ltr", "litre", "liter", "litres", "liters"];

/** Unit of the planned output. Litres get one spelling because the dashboard adds up reports in "ลิตร". */
export function outputUnitOf(formulaUnit: string) {
  const unit = formulaUnit.trim();
  return litreNames.includes(unit.toLowerCase()) ? "ลิตร" : unit;
}

/**
 * The amount typed on an order multiplies the BOM formula: 1 is the formula as it is, 2 is twice that.
 * The real output is that many times the base quantity of the formula.
 */
export const plannedOutput = (amount: number, batchSize: number) => Number((amount * batchSize).toPrecision(12));

type PlannedLine = { plannedQuantity: number; plannedUnit: string };
/** Older orders were typed as the output itself, and a formula made for 1 unit gives the same number. */
export const isOutputAmount = (amount: number, line: PlannedLine) => line.plannedQuantity === amount;
/** Orders saved before litres were supported are all in tonnes. */
export const plannedUnitOf = (line?: Partial<PlannedLine>) => line?.plannedUnit || "ตัน";

const weightOrVolume: { names: string[]; amount: number }[] = [
  { names: [...litreNames, "kg", "กก.", "กก", "กิโลกรัม"], amount: 1 },
  { names: ["g", "กรัม", "ก.", "ml", "มล.", "มล", "มิลลิลิตร", "cc", "ซีซี"], amount: 0.001 },
  { names: ["t", "ton", "tonne", "ตัน"], amount: 1000 },
];
const baseAmount = (unit: string) =>
  weightOrVolume.find((row) => row.names.includes(unit.trim().toLowerCase()))?.amount ?? null;

/**
 * The rate is the usage itself as a percentage, as the factory asked: 0.792 kg or litre is 79.2%, and it grows
 * with the amount. Only orders planned in tonnes are divided by their output, or every rate would be in the
 * thousands. A material counted in pieces has no rate.
 */
export function materialRates(rows: { quantity: number; unit: string }[], output: number, outputUnit: string) {
  const made = baseAmount(outputUnit) === 1000 ? output * 1000 : 1;
  return rows.map((row) => {
    const used = baseAmount(row.unit);
    return used === null || !(made > 0) || !(row.quantity > 0) ? null : (row.quantity * used) / made;
  });
}

export const formatRate = (rate: number | null) => rate === null ? "—" : `${(rate * 100).toFixed(1)}%`;
export const formatUsage = (value: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 6 });
export const formatOrderAmount = (value: number) =>
  Number.isFinite(value) ? value.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 6 }) : "";
