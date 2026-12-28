// Route segments are application-owned. Display labels and grants come from the tenant.
export const businessModules = new Map([
  ["audit_log", "audit_log"],
  ["bom", "bom"],
  ["dashboard", "dashboard"],
  ["delivery-orders", "delivery_orders"],
  ["effervescent_material_ledger", "effervescent_material_ledger"],
  ["fertilizer-powder-mixing", "fertilizer_powder_mixing"],
  ["finished-goods-movements", "finished_goods_movements"],
  ["production_pending_packing", "production_pending_packing"],
  ["finished-goods-orders", "finished_goods_orders"],
  ["invoices", "invoices"],
  ["lab_sample_receiving", "lab_sample_receiving"],
  ["material-issues", "material_issues"],
  ["material-receiving-inspection", "material_receiving_inspection"],
  ["material-requisitions", "material_requisitions"],
  ["nc-reports", "nc_reports"],
  ["organic_extraction_material_ledger", "organic_extraction_material_ledger"],
  ["organic_extraction_temperature", "organic_extraction_temperature"],
  ["organic_raw_material_receiving", "organic_raw_material_receiving"],
  ["packaging-report", "packaging_report"],
  ["packing-summary", "packing_summary"],
  ["pr", "pr"],
  ["product-production-orders-v1", "product_production_orders_v1"],
  ["production-orders", "production_orders"],
  ["production-quality", "production_quality"],
  ["production-receipts-v1", "production_receipts_v1"],
  ["production-reports", "production_reports"],
  ["products", "products"],
  ["purchase-orders", "purchase_orders"],
  ["qc-organic-fertilizer", "qc_organic_fertilizer"],
  ["qc_product_weight_check", "qc_product_weight_check"],
  ["qc_raw_material", "qc_raw_material"],
  ["raw-material-receiving", "raw_material_receiving"],
  ["sample-submission-log", "sample_submission_log"],
  ["sample-submissions", "sample_submissions"],
  ["settings", "settings"],
  ["stock_customer_materials", "stock_customer_materials"],
  ["stock_products", "stock_products"],
  ["stock_products_bio", "stock_products_bio"],
  ["stock_raw_material_codes", "stock_raw_material_codes"],
  ["stock_remaining_materials_ff", "stock_remaining_materials_ff"],
  ["stock_rm_ff", "stock_rm_ff"],
  ["stock_wip_ff", "stock_wip_ff"],
  ["wip-receiving-issuing", "wip_receiving_issuing"],
]);
export function modulePage(path: readonly string[]) {
  const [head, id, action] = path;
  if (path.length === 1) return businessModules.get(head);
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  if (
    head === "pr" &&
    (path.length === 2 || (path.length === 3 && action === "edit"))
  )
    return "pr";
  if (
    path.length === 2 &&
    ["invoices", "delivery-orders", "production-orders"].includes(head) &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  )
    return businessModules.get(head);
}

// Only modules that mount the shared settings provider can load master data.
const masterConsumers = new Set(
  [...businessModules.values()].filter(
    (key) =>
      ![
        "dashboard",
        "production_orders",
        "delivery_orders",
        "invoices",
        "products",
        "audit_log",
        "production_pending_packing",
      ].includes(key),
  ),
);
export function canReadMasters(modules: readonly string[]) {
  return modules.some((key) => masterConsumers.has(key));
}
