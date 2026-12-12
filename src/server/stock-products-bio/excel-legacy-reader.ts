import { read, utils } from "xlsx";
import { STOCK_SHEET, type PreviewWorkbook } from "../../features/stock_products_bio/stock_products_bio_domain.ts";
import { legacySourceCell, mapLegacyBioWorkbook, type BioLegacySheet } from "./excel-legacy-layout.ts";

// This module is only imported by the server-side BIO Excel parser.
// Accept actual OLE/BIFF8 files, not HTML/CSV disguised as .xls.
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
export function previewBioLegacyExcel(fileName: string, bytes: ArrayBuffer): PreviewWorkbook {
  const data = new Uint8Array(bytes);
  if (data.length < 512 || data.length >= 4 * 1024 * 1024 || !OLE_SIGNATURE.every((b, i) => data[i] === b)) throw new Error("BIO_XLS_SIGNATURE_INVALID");
  const workbook = read(data, { type: "array", cellFormula: true, cellDates: false, cellText: true, sheetStubs: false, dense: false });
  const sheets: BioLegacySheet[] = workbook.SheetNames.map(name => {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new Error("SHEET_LAYOUT_MISMATCH");
    function* cells(): BioLegacySheet["cells"] {
      for (const [address, value] of Object.entries(sheet)) {
        if (address.startsWith("!")) continue;
        if (!/^[A-Z]+[1-9][0-9]*$/.test(address)) throw new Error("INVALID_CELL_ADDRESS");
        const { r, c } = utils.decode_cell(address);
        yield { row: r + 1, column: c + 1, cell: legacySourceCell(value, name !== STOCK_SHEET && c === 0 && r >= 3) };
      }
    }
    return { name, cells: cells() };
  });
  return mapLegacyBioWorkbook(fileName, sheets);
}
