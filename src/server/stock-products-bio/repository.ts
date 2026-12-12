import "server-only";
import { reportGroups, type StoredDocument } from "../../features/stock_products_bio/stock_products_bio_domain";
import type { StockWriteQueries } from "@/app/api/stock/_lib/stock-write-database";

export async function readBioReport(db:StockWriteQueries, period:string):Promise<StoredDocument[]> {
  const groups=reportGroups(period);
  const rows=await db.query(`SELECT d.id::text AS id, d.document_type,
    to_char(d.document_date,'YYYY-MM-DD') AS document_date,
    d.source_group_code, l.source_sheet_name, l.source_data, l.note
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id=d.id
    WHERE d.source_group_code = ANY(string_to_array($1, ','))
      AND d.status = 'CONFIRMED'
      AND d.customer_id IS NULL AND l.item_id IS NULL
      AND l.owner_kind = 'UNKNOWN' AND l.owner_customer_id IS NULL
      AND ((d.document_type = 'SNAPSHOT' AND d.source_group_code = $2 AND d.document_date = $3::date)
        OR (d.document_type = 'SO' AND d.source_group_code <> $2))
    ORDER BY d.source_group_code,d.id,l.line_no`,[groups.join(","),groups[0],`${period}-01`]);
  return rows.map(r=>{
    if(typeof r.id!=="string" || typeof r.document_type!=="string" || typeof r.source_group_code!=="string" || !groups.includes(r.source_group_code) || (r.document_date!==null && typeof r.document_date!=="string") || (r.source_sheet_name!==null && typeof r.source_sheet_name!=="string") || (r.note!==null && typeof r.note!=="string")) throw new Error("BIO_STORED_ROW_INVALID");
    return {id:r.id,document_type:r.document_type,document_date:r.document_date,source_group_code:r.source_group_code,source_sheet_name:r.source_sheet_name,source_data:r.source_data,note:r.note};
  });
}
