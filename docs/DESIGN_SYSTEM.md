# ระบบออกแบบ UI โรงงาน

เนื้อหาต่อไปนี้บันทึกมาตรฐานและตัวอย่างจาก Phase 1 ก่อนแก้หน้าจอให้ตรวจ [ธีม](../app/globals.css), [branding](../src/lib/branding.ts) และ [ส่วนประกอบร่วม](../src/components/factory/patterns.tsx) ในโค้ดปัจจุบัน พฤติกรรม mock login ใช้กับเดโมเท่านั้น ดู [การเข้าสู่ระบบจริง](API.md)

## Shared UI standard

Workspace surface hierarchy uses a cool neutral canvas with white cards/controls, clearer input borders and brand-tinted table headers. PR filters/actions share one shadcn Card toolbar; bulk commands appear after selection. Shared button feedback uses 180ms ease-out hover/press transforms, with 240ms header/toolbar/tab entry motion. Reduced-motion disables entry animation and button transforms.

- `src/lib/branding.ts`: centralized `FactoryBranding` defaults and theme presets. New factories change this configuration rather than individual business pages.
- `app/globals.css`: one light theme using semantic tokens; branding derives primary/foreground/accent/ring values globally, including portaled dialogs. Status success/warning/danger tones stay semantic.
- `components/ui`: generated shadcn primitives, following the [official installation conventions](https://ui.shadcn.com/docs/installation/manual).
- `components/factory/patterns.tsx`: PageHeader, SectionCard, InfoRow/InfoGrid, StatusBadge, FilterBar, FactoryDataTable, Pagination, EmptyState, LoadingState, ErrorState, back/refresh actions.
- `FormDialog`: labeled fields, required trimmed reasons, numeric validation, local error messages, modal focus management.
- `ConfirmDialog`: shared AlertDialog confirmation.
- `AttachmentGallery`: local image previews; PDF is an explicitly labeled demo document card, not a real PDF.
- `DemoProvider`: typed in-memory state shared across navigation. Reloading the browser resets changes. No localStorage or persistence.
- Price changes do not retroactively alter amounts stored in existing mock order items.
- Refresh only confirms reading the local demo state; it does not fetch or reset the state.
- PR printing opens an isolated A4 requisition preview and calls the browser print dialog (including user-managed Save as PDF). PR data remains mock; other document print/export actions remain UI-only unless separately implemented.

## Factory branding and Login

### Combined factory navigation

`src/lib/constants/navigation.ts` consolidates the verified iCON, iTech and iFoam sidebar inventory into 30 canonical menu items grouped by operation. Legacy labels for the same intake, material requisition, internal production order and production-report workflows are represented once; factory/site variants belong inside the canonical workspace rather than separate menus. Implemented links stay within the template. Unimplemented modules show **เร็วๆนี้** and an inline explanation rather than a fabricated route or a link to production. This consolidation changes navigation only: it does not merge distinct business documents, integrations or access rules.

### Visual polish pass

The shared UI now uses an enterprise/minimal hierarchy informed by ui-ux-pro-max: a dark neutral navigation rail, light workspace, clearer page/section headings, coordinated card/table/filter spacing, and a framed Login form. Factory primary/accent configuration remains unchanged. The search's marketing hero recommendation was rejected because it does not fit the ERP workspace; no generated design-system output was persisted.

Thai typography uses a self-hosted Noto Sans Thai variable font from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/notosansthai), with the SIL Open Font License retained in `public/fonts/OFL-NotoSansThai.txt`. No font requests to a third-party service are needed at runtime. Mobile targets and reduced-motion handling are defined in shared CSS.

Checks for this pass: the two focused Node test files passed **9 tests**; `git diff --check` passed. Login and Dashboard were visually reviewed at 1440×900 and 375×812, with mock entry, mobile Sheet, desktop collapse/expand and Gold branding save/restore exercised. The existing dev server at localhost:3002 was reused; the attempted second dev server at 3010 exited without replacing it. No production build, lint, typecheck, full E2E suite or real integration check ran. This is not an exhaustive accessibility or all-workflow certification.

Open **ตั้งค่า** on Login or the sidebar to navigate to the full **/settings** page (not a modal). **ตั้งค่าโรงงาน** configures factory name, short name, logo, primary color and an optional desktop Login background image. PNG/JPEG/WebP images are limited to 512 KB each, validated and stored browser-locally; old branding records remain compatible. Saving updates branding without changing business pages. **ตั้งค่าผู้ใช้** edits fictional users, departments, roles, active status and explicit per-user module visibility, with a saved visibility summary. Roles/departments do not implicitly grant modules. User edits live only in page memory and reset when leaving; no accounts are created, no user data is stored and no routes/API are protected. This is NOT real access control. iTech users and iCON permissions were read-only behavioral references; no reference UI source was copied.

- Defaults and presets: `src/lib/branding.ts`; the initial factory is Ionflow Factory / IF.
- Browser persistence: only `{ factoryName, shortName, logoDataUrl, loginImageDataUrl, primaryColor }` in `ionflow.factory-branding.v1`. No password, token, account details or business data is stored.
- Logo: PNG/JPEG/WebP, up to 512 KB, decoded in the browser; no SVG, external URL, or upload request.
- Invalid/corrupted storage falls back safely. If browser storage is blocked/full, customization works in memory and the editor reports that it cannot persist.
- Reset restores the default branding. Browser-local configuration is a demo convenience, not deployment configuration or protected tenant settings.
- Initial server HTML uses default branding; saved browser branding is restored after hydration. A brief default-theme flash can occur.
- Desktop sidebar collapses to an icon rail with accessible labels/tooltips. Mobile Sheet remains fully expanded regardless of the desktop state. Collapse state is not persisted.
- `/login` is outside the factory shell. The supplied email/password are fictional; submitting resets the fields and navigates to `/dashboard` without reading/saving credentials or checking a real account.
- Forgot-password opens an explanatory mock dialog; it sends no email. The user menu can return to Login, but this is not a real logout.
- Business routes remain directly accessible; **no authentication or route guard exists**.

## Responsive and accessibility behavior

Desktop: collapsible fixed sidebar, topbar, shared page spacing, multi-column cards and form grids.
Tablet/mobile: Sheet navigation, stacked cards/forms and wrapped action buttons.
Enterprise tables keep a minimum readable width and scroll horizontally inside a keyboard-focusable region.
Radix dialogs provide keyboard/focus behavior; all modal content has titles/descriptions.
Inputs have associated labels; icon-only controls have accessible names.
Status tones use the semantic palette, not per-page hexadecimal colors.
