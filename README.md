# IonFlow Factory Platform

**สำหรับทีม DEV และ Platform** เริ่มจาก [คู่มือร่วมและสารบัญเก้าโมดูล](docs/CODING-STANDARDS.md) และ [รายการตรวจ PR](docs/PR-CHECKLIST.md) ฉบับรอตรวจทาน เนื้อหาเดโมรุ่นแรกด้านล่างใช้ดูประวัติ UI ตรวจพฤติกรรมปัจจุบันกับโค้ดและเอกสารแต่ละโมดูล

คู่มือเริ่มใช้งานและสารบัญเอกสารสำหรับทีมพัฒนาแพลตฟอร์มโรงงาน

| ต้องการดู | เอกสารหลัก |
| --- | --- |
| กฎการแก้โค้ดและความปลอดภัย | [AGENTS.md](AGENTS.md) |
| จุดเริ่มทำงานรอบถัดไป | [handoffs/CURRENT.md](handoffs/CURRENT.md) |
| ประวัติการเปลี่ยนแปลง | [CHANGELOG.md](CHANGELOG.md) |
| เป้าหมายและขอบเขตโครงการ | [PROJECT.md](docs/PROJECT.md) |
| โครงสร้างระบบและเส้นทางข้อมูล | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| แผนงาน | [ROADMAP.md](docs/ROADMAP.md) |
| สถานะและหลักฐาน | [STATUS.md](docs/STATUS.md) |
| กฎการลงทะเบียนและเปิดโรงงาน | [BUSINESS_RULES.md](docs/BUSINESS_RULES.md) |
| ฐานข้อมูล บทบาท และ migration | [DATABASE.md](docs/DATABASE.md) |
| API สำหรับ Super Admin | [API.md](docs/API.md) |
| การยืนยันตัวตนและขอบเขตสิทธิ์ | [SECURITY.md](docs/SECURITY.md) |
| มาตรฐาน UI และการเข้าถึง | [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) |
| แนวทางทดสอบ | [TESTING.md](docs/TESTING.md) |
| การเตรียมเว็บและ worker ก่อนเผยแพร่ | [DEPLOYMENT.md](docs/DEPLOYMENT.md) |

## Run locally

See the [installation guide](INSTALL.md) for package setup and local startup on Windows. For Firebase sign-in and database access, follow the [identity and access setup](docs/identity-access.md).

เครื่องพัฒนาเดิมใช้ `D:\Program Files\Project\ionflow-factory-platform` และเคยเปิดที่พอร์ต 3001 ให้ตรวจพอร์ตจากผลตอนเริ่มเซิร์ฟเวอร์

---

## คู่มือเดโม UI รุ่นแรก

เนื้อหาตั้งแต่ส่วนนี้เป็นบันทึกของต้นแบบ Phase 1 รวมถึง mock login และข้อมูลจำลอง ตรวจสอบพฤติกรรมระบบปัจจุบันจากโค้ดก่อนใช้งาน ดู [ผลตรวจเดโมเดิม](CHANGELOG.md)

Phase 1 reusable factory interface. Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui (Radix) + lucide-react. **All records, organizations, people, IDs, dates, and images are fictional demo data.**

## Pages

| Route | Implementation |
| --- | --- |
| /login | Branded mock Login, password visibility, mock recovery dialog, demo entry |
| /dashboard | Summary cards, grouped statuses, recent orders, work queue |
| /production-orders | Applied filters, source tabs, standard columns, pagination, explicit loading/empty/error demos |
| /production-orders/po-01 | Eleven ordered detail sections, workflow, schedule proposal, images, masked driver, timeline |
| /production-orders/po-02 | Pending cancellation example; accept/reject with a reason |
| /delivery-orders | Filters and delivery document table |
| /delivery-orders/do-1 | Seven sections, edit draft shipping details, confirm/cancel dialogs |
| /invoices | Filters, tax totals, UI-only export action |
| /invoices/inv-1 | Five detail sections, discount/VAT/total, cancellation |
| /products | Product and price tabs, edit demo details, set/change prices |

Other mock IDs are available from their list tables. Unknown IDs show the not-found page.

## Structure

```text
app/
  layout.tsx, globals.css, page.tsx, not-found.tsx
  (factory)/
    layout.tsx, loading.tsx, error.tsx
    dashboard/
    production-orders/ + [productionOrderId]/
    delivery-orders/ + [deliveryOrderId]/
    invoices/ + [invoiceId]/
    products/
src/
  components/
    ui/                  16 installed shadcn primitives
    factory/             shell, patterns, demo-provider, branding-provider/editor/logo, dialogs, gallery, item-table, timeline
  features/
    dashboard/
    production-orders/
    delivery-orders/
    invoices/
    products/
    documents/           shared delivery/invoice list pattern
    login/               mock Login only, outside the factory shell
  lib/
    constants/status.ts
    formatters/
    mock-data/
    utils.ts
    branding.ts          defaults, storage validation, logo restrictions, theme derivation
public/demo/              three original local SVG illustrations
scripts/
  factory-ui.contract.test.mjs
  factory-branding.unit.test.mjs
```

ดู [มาตรฐาน UI](docs/DESIGN_SYSTEM.md) และ [รายการตรวจเดโม](docs/TESTING.md)

## Purchase requisitions (PR) demo

Routes `/pr`, `/pr/new`, `/pr/[prId]`, `/pr/[prId]/edit` use shared shadcn patterns. PR state and its audit events live in `PRProvider` for the current app session only; reload resets them. Other existing module workflows are unchanged.

- Drafts may be incomplete but reject invalid dates, non-positive quantities, negative/invalid prices and mismatched mock master data. Submission requires complete fields. Quantities support four decimal places, prices two.
- Mock requester/department, warehouse, product/unit and supplier selectors maintain matching names/codes. The actor switcher has been removed. Commands use the fixed mock administrator shown by the template, with no real authentication or production authorization. The assigned approver remains document metadata; production must enforce authenticated permissions on the server rather than trust a client-side actor name.
- Estimated amounts use exclusive demo VAT 7%, rounded per line to satang. Missing prices remain incomplete; known subtotal is labelled partial. Mixed units are never summed together.
- Workflow: draft/rejected → pending → approved → partial/full demo PO → closed. Negative actions require reasons. Cancelling an approved/partial PR stops further ordering but preserves existing demo PO records; it does not cancel POs.
- Related demo POs track ordered/remaining quantities and forbid oversupply. These are allocations for UI testing, not a real PO module or supplier order.
- Copy creates a new draft with zero ordered quantities and no inherited approval history. Delete is draft-only, with session audit retained and document number reserved. Stale editor revisions cannot overwrite newer changes. Bulk actions validate every selected record before applying any changes.
- PR list create/view/edit actions use shared shadcn Dialog with the existing editor/detail components and callbacks; direct routes remain available. Official shadcn Checkbox supports row selection and checked/mixed/select-all-current-page states. Page size sits beside bottom pagination. Browser printing uses isolated iframe `srcDoc`, escaped content, restrictive CSP, no scripts and an A4 requisition layout using current branding, items, totals and signature placeholders; it never labels PR as PO. Real printer output is user-managed. Excel export remains a mock preview. Import uses a predefined fictional example, rejects duplicate references, never reads an Excel file and never overwrites an existing PR.
- PR create/edit/workflow/delete events appear in `/audit_log` with actor and before/after fields until reload. Other module actions are not recorded.

Focused verification: `node --test scripts/pr-workflow.unit.test.mjs scripts/audit-log.unit.test.mjs scripts/sidebar-menu.contract.test.mjs`. No new dependencies, APIs, database, credentials or cloud resources were added.

## Audit snapshots

Open `/audit_log` or **ประวัติการแก้ไข** in the sidebar. Search by actor/document/summary, combine action/module/user/date filters, paginate, and inspect read-only before/after snapshots. Dates use Asia/Bangkok; both date endpoints are inclusive. Fictional fixtures in `src/lib/mock-data/audit-log.ts` are combined with in-memory PR events only. No audit API, persistence, real user data, or credentials are included.

“Old projects” / “โปรเจคเก่า” means iCON (`ionflow-icon`), iTech (`ionflow-itech`), and iFoam (`ionique-ifoam`), used as read-only references.

Focused check: `node --test scripts/audit-log.unit.test.mjs scripts/sidebar-menu.contract.test.mjs`.

## BOM formula UI demo

Open `/bom` from **สูตรผสมวัตถุดิบ**. The isolated `BOMProvider` owns masters, versioned formulas, ingredients, packaging, defaults, timestamps and per-formula demo history. Shared shadcn dialogs keep the header/close control visible while the body scrolls. Search, metadata filters, pagination and normal/loading/empty demo modes use existing Factory patterns.

## Production execution demo

The Production menu has four canonical destinations: `/bulk-production-orders`, `/bom`, `/production-reports` and `/production-receipts`. **ใบสูตรผลิต** is issued and printed inside a saved production order, where it snapshots the active BOM version and calculated material quantities; it is not a second formula master. **คลัง BOM** was removed as a duplicate destination—future hierarchy/where-used needs belong inside `/bom`.

`ProductionFlowProvider` keeps the mock order → formula snapshot → actual report → output receipt chain consistent across client navigation. Reports own actual output/material usage and do not post stock. Only confirmation in `/production-receipts` commits a WIP/FG `RECEIPT` to the shared in-memory Stock Ledger, rejects over-receipt, uses an idempotent operation ID, and locks confirmed receipts. All production-flow data still resets on full reload and is not a backend workflow.

- Normalized master codes and per-master versions are unique. Existing version identities are locked; new versions are separate records. RAW_MATERIAL/SUB_MATERIAL masters are components, not formula parents, matching iCON.
- Defaults must belong to the master and be ACTIVE. Changing defaults never changes other formula statuses. Confirmed deletion rejects formula/default/component references; there is no cascade.
- Quantities and batch sizes must be finite and positive. At least one ingredient is required, packaging is optional, and duplicate components within a group or missing/self references are rejected. No stock deduction or multi-level explosion.
- Excel selection displays the filename only. Loading sample data uses fictional fixtures, not file contents. Preview reports duplicate codes/versions and row errors; confirmation atomically adds valid selected rows to BOM state without overwrites. No real file parser or upload.
- State survives modal switches while `/bom` remains mounted, but resets on navigation away or reload. No unrelated providers, APIs, database, auth or production integration was changed.

Focused check: `node --test scripts/bom.unit.test.mjs scripts/sidebar-menu.contract.test.mjs`.

## Integration boundaries

Settings now includes **แผนก/ฝ่าย** and **คลังสินค้า** tabs. Both use shared shadcn tables, search/type/status filters, inline add/edit forms, active/inactive controls and confirmed deletion. Mock records live in `src/lib/mock-data/master-settings.ts`; changes survive tab switches only while Settings remains mounted. These new catalogs are not yet wired to PR or user-assignment options and have no backend/persistence. Focused validation check: `node --test scripts/master-settings.unit.test.mjs`.

Backend integration: **not implemented**.
Database/migrations: **not implemented**.
Deployment: **not performed**.
Commit/push/PR: **not performed**.
iCON, iTech, iFoam and Sales Hub: **not modified by this task**.

Deferred: real API adapters, authentication/permissions, document creation and persistence, actual file upload/download/printing/export, workflow business rules, protected attachment URLs, database, event/outbox workers, settings, deployment and production hardening.

Suggested commit message: `feat(factory-ui): build reusable factory interface with shadcn`.
