# การทดสอบ

## เลือกตามส่วนที่แก้

รันจากรากโครงการด้วย Node.js 24 เลือกเฉพาะคำสั่งที่ตรงกับงาน

```powershell
node --test scripts/platform-admin-authorization.unit.test.mjs
node --test scripts/factory-template.unit.test.mjs
node --test scripts/job-database.unit.test.mjs
```

การทดสอบสิทธิ์ใช้ตัวจำลองที่ขอบเขต Firebase และ PostgreSQL ผลผ่านไม่ยืนยันสิทธิ์บน Cloud SQL

## PostgreSQL แยกสำหรับทดสอบ

ใช้ [คู่มือเทมเพลต](factory-template-review.md), [การกู้คืนฐานข้อมูล](factory-database-recovery.md) และ [การกู้คืนงาน](provisioning-job-recovery.md) ตรวจเป้าหมายก่อนรัน ห้ามใช้ production สร้างข้อมูลทดลอง

บันทึกคำสั่งที่รัน ผล และข้อจำกัดไว้ใน [สถานะ](STATUS.md) แยกจาก [ผลตรวจในอดีต](../CHANGELOG.md)

## ตรวจ UI เดโม Phase 1 ด้วยตนเอง

1. Open each list and navigate to a detail row and back. Check sidebar active state.
2. Production Orders: switch sources; filter by date, status and cancellation; paginate.
3. Select normal/empty/loading/error table demos; retry returns to normal.
4. In po-01 mark materials ready, approve, start production, mark completed, then ready for pickup. Verify state also updates the list/dashboard.
5. Open a negative action; submitting an empty or whitespace-only reason must not save. Escape/cancel must leave state unchanged.
6. Propose a completion/pickup date; pickup cannot precede completion.
7. Preview all local images; verify PDF shows a demo card and ID stays masked.
8. In po-02 accept/reject cancellation; verify decision details.
9. Edit/confirm/cancel a draft delivery order; cancel an invoice.
10. Set a price for DEMO-P003 and change another price; verify unchanged existing order amounts.
11. Review at 1440, 768 and 390 pixels. Check horizontal tables, mobile Sheet and stacked grids.
12. Reload the browser; all state must return to the centralized fixtures.
13. Customize factory name/short name and choose Gold; verify Login, sidebar, topbar, buttons, focus and tabs update. Reload: branding remains while business state resets.
14. Upload an allowed small logo; reject SVG/oversized/corrupt files. Remove logo and restore defaults.
15. Collapse desktop sidebar, use icon tooltips and expand again; at mobile width, open Sheet and verify full labels.
16. Submit the mock Login, reveal/hide the dummy password, open mock recovery and return via the user menu. Verify no credential data appears in browser storage.
