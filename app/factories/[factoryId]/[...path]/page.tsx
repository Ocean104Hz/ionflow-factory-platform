import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FactoryWorkspace } from "../workspace";
import { modulePage } from "@/src/lib/business-modules";
import { withBusinessSession } from "@/src/server/factory-runtime/business";
import { requireFactoryModule } from "@/src/server/auth/auth-service";
import { readFactoryAudit } from "@/src/server/qc-documents";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { SettingsPostgresProvider } from "@/src/components/factory/use-settings-postgres";
import { MasterDataProvider } from "@/src/features/master-data/master-provider";
import { MixingProvider } from "@/src/features/fertilizer-powder-mixing/mixing-provider";
import { PRProvider } from "@/src/features/purchase-requisitions/pr-provider";
import { BOMProvider } from "@/src/features/bom/bom-provider";
import { ProductionQualityProvider } from "@/src/features/production-quality/production-quality-provider";
import { PackagingProvider } from "@/src/features/packaging-reports/packaging-provider";
import { LoadingState } from "@/src/components/factory/patterns";
import { AuditLog } from "@/src/features/audit-log/audit-log";
import {
  FoliarDocumentList,
  FoliarPriceRegister,
} from "@/src/features/documents/foliar-document-list";
import { FoliarDocumentDetail } from "@/src/features/documents/foliar-document-detail";
import { FactoryHubOrders } from "@/src/features/production-orders/factory-hub-orders";
import { PurchaseOrdersWorkspace } from "@/src/features/purchase-orders/po-workspace";
import { PRList } from "@/src/features/purchase-requisitions/pr-list";
import { PREditor } from "@/src/features/purchase-requisitions/pr-editor";
import { PRDetail } from "@/src/features/purchase-requisitions/pr-detail";
import { PREditPage } from "@/src/features/purchase-requisitions/pr-edit-page";
import { StockProductsBioPreview } from "@/src/features/stock_products_bio/stock_products_bio_preview";
import { RawMaterialPaperWorkspace } from "@/src/features/raw-material-inspections/raw-material-paper-workspace";
import { RawMaterialInspections } from "@/src/features/raw-material-inspections/raw-material-inspections";
import "@/src/features/raw-material-inspections/paper-theme.css";
import { BOMList } from "@/src/features/bom/bom-list";
import { EffervescentMaterialLedgerWorkspace } from "@/src/features/effervescent_material_ledger/effervescent_material_ledger_workspace";
import { MixingList } from "@/src/features/fertilizer-powder-mixing/mixing-list";
import { MovementReportWorkspace } from "@/src/features/finished-goods-movements/movement-report-workspace";
import { ProductionPendingPackingWorkspace } from "@/src/features/production_pending_packing/production_pending_packing_workspace";
import { FinishedGoodsOrderWorkspace } from "@/src/features/finished-goods-orders/finished-goods-order-workspace";
import { LabSampleReceivingWorkspace } from "@/src/features/lab_sample_receiving/lab_sample_receiving_workspace";
import { MaterialIssueWorkspace } from "@/src/features/material-issues/material-issue-workspace";
import { MaterialReceivingInspectionWorkspace } from "@/src/features/material-receiving-inspection/material-receiving-inspection-workspace";
import { MaterialRequisitionWorkspace } from "@/src/features/material-requisitions/material-requisition-workspace";
import { NCReportWorkspace } from "@/src/features/nc-reports/nc-report-workspace";
import { OrganicExtractionMaterialLedgerWorkspace } from "@/src/features/organic_extraction_material_ledger/organic_extraction_material_ledger_workspace";
import { OrganicExtractionTemperatureWorkspace } from "@/src/features/organic_extraction_temperature/organic_extraction_temperature_workspace";
import { OrganicRawMaterialReceivingWorkspace } from "@/src/features/organic_raw_material_receiving/organic_raw_material_receiving_workspace";
import { PackagingWorkspace } from "@/src/features/packaging-reports/packaging-workspace";
import { PackingSummaryWorkspace } from "@/src/features/packing-summary/packing-summary-workspace";
import { ProductProductionOrdersV1Workspace } from "@/src/features/product-production-orders-v1/workspace";
import { ProductionQualityWorkspace } from "@/src/features/production-quality/production-quality-workspace";
import { ProductionReceiptV1Workspace } from "@/src/features/production-receipts-v1/production-receipt-v1-workspace";
import { ProductionReportsWorkspace } from "@/src/features/production-flow/production-reports-workspace";
import { OrganicWorkspace } from "@/src/features/qc-organic-fertilizer/qc-organic-workspace";
import { QcProductWeightCheckWorkspace } from "@/src/features/qc_product_weight_check/qc_product_weight_check_workspace";
import { ReceivingHeaderWorkspace } from "@/src/features/raw-material-receiving/receiving-header";
import { SubmissionLogWorkspace } from "@/src/features/sample_submission_log/submission_log_workspace";
import { SampleSubmissionWorkspace } from "@/src/features/sample-submissions/sample-submission-workspace";
import { SettingsPage } from "@/src/components/factory/settings-page";
import { StockCustomerMaterialsWorkspace } from "@/src/features/stock_customer_materials/stock_customer_materials_workspace";
import { StockProductsWorkspace } from "@/src/features/stock_products/stock_products_workspace";
import { StockRawMaterialCodesWorkspace } from "@/src/features/stock_raw_material_codes/stock_raw_material_codes_workspace";
import { StockRemainingMaterialsFfWorkspace } from "@/src/features/stock_remaining_materials_ff/stock_remaining_materials_ff_workspace";
import { StockRmWorkspace } from "@/src/features/stock_rm_ff/stock_rm_ff_workspace";
import { StockWipWorkspace } from "@/src/features/stock_wip_ff/stock_wip_ff_workspace";
import { WipReceivingIssuingWorkspace } from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_workspace";

type Props = {
  params: Promise<{ factoryId: string; path: string[] }>;
  searchParams: Promise<{ pr?: string }>;
};
export default function Page(props: Props) {
  return (
    <Suspense fallback={<LoadingState />}>
      <ModulePage {...props} />
    </Suspense>
  );
}
async function ModulePage({ params, searchParams }: Props) {
  const { path } = await params;
  const moduleKey = modulePage(path);
  if (!moduleKey) notFound();
  const [name, id, action] = path;
  const { pr } = await searchParams;
  return (
    <FactoryWorkspace
      params={params}
      moduleKey={moduleKey}
      render={async ({ factoryId, user, session, canChangeOrders }) => {
        if (name === "production_pending_packing")
          return <ProductionPendingPackingWorkspace key={factoryId} />;
        if (name === "production-orders")
          return (
            <FactoryHubOrders
              factoryId={factoryId}
              canChange={canChangeOrders}
              initialOrder={id}
            />
          );
        if (
          ["audit_log", "delivery-orders", "invoices", "products"].includes(
            name,
          )
        ) {
          return withBusinessSession(session, factoryId, false, async (ctx) => {
            requireFactoryModule(ctx.user, moduleKey);
            if (name === "audit_log")
              return <AuditLog entries={await readFactoryAudit(ctx.user)} />;
            if (name === "products")
              return FoliarPriceRegister({
                canEdit: ctx.user.roles.includes("factory_admin"),
              });
            const kind = name === "invoices" ? "INVOICE" : "DELIVERY_ORDER";
            return id
              ? FoliarDocumentDetail({ kind, id })
              : FoliarDocumentList({ kind });
          });
        }
        function content() {
          switch (name) {
            case "bom":
              return <BOMList />;
            case "effervescent_material_ledger":
              return <EffervescentMaterialLedgerWorkspace />;
            case "fertilizer-powder-mixing":
              return <MixingList />;
            case "finished-goods-movements":
              return <MovementReportWorkspace />;
            case "finished-goods-orders":
              return <FinishedGoodsOrderWorkspace />;
            case "lab_sample_receiving":
              return <LabSampleReceivingWorkspace />;
            case "material-issues":
              return <MaterialIssueWorkspace />;
            case "material-receiving-inspection":
              return <MaterialReceivingInspectionWorkspace />;
            case "material-requisitions":
              return <MaterialRequisitionWorkspace />;
            case "nc-reports":
              return <NCReportWorkspace />;
            case "organic_extraction_material_ledger":
              return <OrganicExtractionMaterialLedgerWorkspace />;
            case "organic_extraction_temperature":
              return <OrganicExtractionTemperatureWorkspace />;
            case "organic_raw_material_receiving":
              return <OrganicRawMaterialReceivingWorkspace />;
            case "packaging-report":
              return <PackagingWorkspace />;
            case "packing-summary":
              return <PackingSummaryWorkspace />;
            case "product-production-orders-v1":
              return <ProductProductionOrdersV1Workspace />;
            case "production-quality":
              return <ProductionQualityWorkspace />;
            case "production-receipts-v1":
              return <ProductionReceiptV1Workspace />;
            case "production-reports":
              return <ProductionReportsWorkspace />;
            case "qc-organic-fertilizer":
              return <OrganicWorkspace />;
            case "qc_product_weight_check":
              return <QcProductWeightCheckWorkspace />;
            case "raw-material-receiving":
              return <ReceivingHeaderWorkspace />;
            case "sample-submission-log":
              return <SubmissionLogWorkspace />;
            case "sample-submissions":
              return <SampleSubmissionWorkspace />;
            case "settings":
              return <SettingsPage />;
            case "stock_customer_materials":
              return <StockCustomerMaterialsWorkspace />;
            case "stock_products":
              return <StockProductsWorkspace />;
            case "stock_raw_material_codes":
              return <StockRawMaterialCodesWorkspace />;
            case "stock_remaining_materials_ff":
              return <StockRemainingMaterialsFfWorkspace />;
            case "stock_rm_ff":
              return <StockRmWorkspace />;
            case "stock_wip_ff":
              return <StockWipWorkspace />;
            case "wip-receiving-issuing":
              return <WipReceivingIssuingWorkspace />;
            case "pr":
              return !id ? (
                <PRList />
              ) : id === "new" ? (
                <PREditor />
              ) : action === "edit" ? (
                <PREditPage id={id} />
              ) : (
                <PRDetail id={id} />
              );
            case "purchase-orders":
              return (
                <PurchaseOrdersWorkspace
                  initialPr={typeof pr === "string" ? pr : ""}
                />
              );
            case "stock_products_bio":
              return (
                <StockProductsBioPreview
                  initialPeriod={todayInBangkok().slice(0, 7)}
                />
              );
            case "qc_raw_material":
              return (
                <div className="factory-qc-itech min-w-0">
                  <RawMaterialPaperWorkspace>
                    <RawMaterialInspections />
                  </RawMaterialPaperWorkspace>
                </div>
              );
            default:
              notFound();
          }
        }
        return (
          <SettingsPostgresProvider key={`${factoryId}/${path.join("/")}`}>
            <MasterDataProvider>
              <MixingProvider>
                <PRProvider
                  user={{
                    id: user.id,
                    displayName: user.displayName,
                    modules: name === "material-receiving-inspection"
                      ? user.modules.filter((key) => key === "pr" || key === "purchase_orders")
                      : ["pr", "purchase-orders"].includes(name)
                        ? user.modules
                        : [],
                  }}
                >
                  <BOMProvider
                    enabled={
                      name === "bom" || name === "product-production-orders-v1"
                    }
                  >
                    <ProductionQualityProvider>
                      <PackagingProvider>{content()}</PackagingProvider>
                    </ProductionQualityProvider>
                  </BOMProvider>
                </PRProvider>
              </MixingProvider>
            </MasterDataProvider>
          </SettingsPostgresProvider>
        );
      }}
    />
  );
}
