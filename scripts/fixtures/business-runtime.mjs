import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function exerciseBusiness({
  a,
  b,
  session,
  otherSession,
  query,
  schema,
  id,
  wire,
  external,
}) {
  const { withBusinessSession } = await import(
    "../../src/server/factory-runtime/business.ts"
  );
  const { businessContext } = await import(
    "../../src/server/factory-runtime/business-context.ts"
  );
  const { getFactoryDatabasePool, listAccessAdministration } = await import(
    "../../src/server/auth/access-repository.ts"
  );
  const { getDevelopmentDatabase } = await import(
    "../../src/server/database/database.ts"
  );
  const { readFactoryMasters, saveFactoryMaster } = await import(
    "../../src/server/factory-masters.ts"
  );
  const { readProduction } = await import("../../src/server/production-v1.ts");
  const { withStockWriteTransaction } = await import(
    "../../app/api/stock/_lib/stock-write-database.ts"
  );
  const { verifyMaterialIssueDatabase, withMaterialIssueReadTransaction } =
    await import("../../src/server/material-issues/material-issue-database.ts");
  const { documentObject } = await import(
    "../../src/server/factory-runtime/storage.ts"
  );
  const runA = (fn, write = true) =>
    withBusinessSession(session, a.id, write, fn);
  const runB = (fn, write = true) =>
    withBusinessSession(otherSession, b.id, write, fn);
  await assert.rejects(withBusinessSession(session, b.id, true, assert.fail), {
    status: 403,
  });
  const stamp = async () =>
    (
      await query(
        "SELECT updated_at FROM platform_admin.factories WHERE id=$1",
        [a.id],
      )
    ).rows[0].updated_at;
  const change = async (uid, suspend, at) => {
    await query("SET ROLE platform_admin_app");
    try {
      return (
        await query(
          "SELECT platform_admin.set_factory_suspended($1,$2,$3,$4) AS changed",
          [a.id, uid, suspend, at],
        )
      ).rows[0].changed;
    } finally {
      await query("RESET ROLE");
    }
  };
  const version = await stamp();
  assert.equal(await change("unknown", true, version), false);
  assert.equal(await change("test-admin", true, version), true);
  await assert.rejects(runA(assert.fail), { status: 403 });
  await runB(async (ctx) => assert.equal(ctx.factory.id, b.id), false);
  assert.equal(await change("test-admin", false, version), false);
  assert.equal(await change("test-admin", false, await stamp()), true);
  assert.equal(await change("test-admin", true, version), false);
  assert.equal(
    (
      await query(
        "SELECT * FROM platform_admin.factory_audit_logs WHERE factory_id=$1 AND action IN ('FACTORY_SUSPENDED','FACTORY_RESUMED')",
        [a.id],
      )
    ).rowCount,
    2,
  );
  const { businessModules } = await import("../../src/lib/business-modules.ts");
  const menu = (
    await query(
      `SELECT module_key,href FROM "${schema}".app_modules WHERE is_active ORDER BY module_key`,
    )
  ).rows;
  assert.deepEqual(
    menu.map((row) => [row.href.slice(1), row.module_key]).sort(),
    Array.from(businessModules).sort(),
  );
  const grants = await query(
    `SELECT r.code FROM "${schema}".app_role_modules rm JOIN "${schema}".app_roles r ON r.id=rm.role_id WHERE module_key IN ('stock_customer_materials','stock_raw_material_codes')`,
  );
  assert.deepEqual(grants.rows, [
    { code: "factory_admin" },
    { code: "factory_admin" },
  ]);
  const image = randomUUID();
  const master = {
    id: "same",
    kind: "units",
    code: "KG",
    name: "kg",
    type: "",
    typeId: "",
    parentId: "",
    start: "",
    end: "",
    contact: "",
    phone: "",
    active: true,
    aliases: [],
  };
  let captured;
  for (const [run, tenant] of [
    [runA, a],
    [runB, b],
  ]) {
    await run(async ({ user, factory, jobId }) => {
      assert.equal(factory.id, tenant.id);
      assert.equal((await readFactoryMasters()).rows.length, 0);
      await saveFactoryMaster({ ...master, name: tenant.code }, null);
      assert.equal((await readFactoryMasters()).rows[0].name, tenant.code);
      assert.ok((await listAccessAdministration()).roles.length > 0);
      assert.ok((await readProduction(user, "bom")).state);
      await verifyMaterialIssueDatabase();
      await withMaterialIssueReadTransaction(async (db) =>
        assert.equal(
          (await db.query("SELECT id FROM foliar_fertilizer.m_material_issues"))
            .rowCount,
          0,
        ),
      );
      await getDevelopmentDatabase().readOnly(async (db) =>
        assert.equal(
          (
            await db.query(
              "SELECT id FROM foliar_fertilizer.m_production_quality",
            )
          ).length,
          0,
        ),
      );
      const insert = (db, number) =>
        db.query(
          "INSERT INTO foliar_fertilizer.m_stock_documents(document_type,document_no,status) VALUES ('RECEIPT',$1,'CONFIRMED')",
          [number],
        );
      await withStockWriteTransaction(async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
        await insert(db, tenant.code);
        await db.query(
          "INSERT INTO foliar_fertilizer.r_stock_document_lines(document_id,line_no,quantity) SELECT id,1,$1 FROM foliar_fertilizer.m_stock_documents",
          [tenant === a ? 12 : 34],
        );
      });
      await assert.rejects(
        withStockWriteTransaction(async (db) => {
          await db.query(
            "UPDATE foliar_fertilizer.r_stock_document_lines SET quantity=999",
          );
          await db.query(
            "DELETE FROM foliar_fertilizer.r_stock_document_lines",
          );
          await db.query("DELETE FROM foliar_fertilizer.m_stock_documents");
          await db.query("DELETE FROM foliar_fertilizer.settings_masters");
          await insert(db, "rollback");
          throw new Error("rollback");
        }),
        /rollback/,
      );
      const obj = documentObject(
        factory.id,
        jobId,
        "sample",
        "same-document",
        image,
      );
      assert.ok(obj.path.startsWith("factories/" + tenant.id + "/documents/"));
      await obj.request(Buffer.from(tenant.code));
      await obj.request(Buffer.from(tenant.code));
      await assert.rejects(
        obj.request(Buffer.from("different")),
        /FACTORY_STORAGE_CONFLICT/,
      );
      assert.equal(await (await obj.request()).text(), tenant.code);
      await assert.rejects(
        documentObject(
          factory.id,
          jobId,
          "receiving",
          "same-document",
          image,
        ).request(),
      );
      captured = getFactoryDatabasePool();
    });
    await assert.rejects(captured.connect());
  }
  assert.equal(businessContext(), undefined);
  const gate = Promise.withResolvers();
  const check = (run, tenant) =>
    run(async (ctx) => {
      const before = businessContext();
      if (tenant === a) await gate.promise;
      else gate.resolve();
      assert.equal(businessContext(), before);
      assert.equal(ctx.factory.id, tenant.id);
      assert.equal((await readFactoryMasters()).rows[0].name, tenant.code);
      const rows = await withStockWriteTransaction(async (db) => {
        await db.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
        );
        assert.deepEqual(
          await db.query(
            "SELECT sum(quantity)::int AS qty FROM foliar_fertilizer.r_stock_document_lines",
          ),
          [{ qty: tenant === a ? 12 : 34 }],
        );
        return db.query(
          "SELECT document_no FROM foliar_fertilizer.m_stock_documents",
        );
      });
      assert.deepEqual(rows, [{ document_no: tenant.code }]);
      if (tenant === b)
        await assert.rejects(
          ctx.pool.query(`SELECT * FROM "${schema}".settings_masters`),
          { code: "42501" },
        );
      await assert.rejects(
        ctx.pool.query(
          "UPDATE foliar_fertilizer.settings_masters SET version=99",
        ),
        { code: "25006" },
      );
      const result = await ctx.pool.query("SELECT $1::text AS value", [
        "foliar_fertilizer.settings_masters",
      ]);
      assert.equal(result.rows[0].value, "foliar_fertilizer.settings_masters");
    }, false);
  await Promise.all([check(runA, a), check(runB, b)]);
  const { createHubDocument, readHubDocument, saveHubPrice } = await import(
    "../../src/server/sales-hub/documents.ts"
  );
  const { submitHubDelivery, readHubDeliveryEvidence } = await import(
    "../../src/server/sales-hub/delivery.ts"
  );
  const { flushFactoryOutbox } = await import(
    "../../src/server/sales-hub/outbox.ts"
  );
  const before = external.events.length;
  const delivery = await runA(async ({ user }) => {
    const doc = await createHubDocument("DELIVERY_ORDER", id, user.email);
    assert.equal(
      (await createHubDocument("DELIVERY_ORDER", id, user.email)).id,
      doc.id,
    );
    assert.ok(doc.number.startsWith("DO-" + a.code));
    const form = new FormData();
    for (const [field, value] of Object.entries({
      driverName: "Driver",
      driverPhone: "0800000000",
      nationalId: "0".repeat(13),
      carrier: "Test",
      plate: "TEST",
      vehicleType: "truck",
      pickup: "2026-12-27T10:00",
    }))
      form.set(field, value);
    for (const category of [
      "DRIVER_ID_DOCUMENT",
      "DRIVER_PHOTO",
      "VEHICLE_PHOTO",
    ])
      form.set(
        category,
        new File([Uint8Array.of(255, 216, 255, 1, 2)], category + ".jpg", {
          type: "image/jpeg",
        }),
      );
    await submitHubDelivery(doc.id, form, user.email);
    await submitHubDelivery(doc.id, null, user.email);
    await saveHubPrice(
      {
        companyId: wire.sourceCompany.id,
        productId: wire.payload.items[0].hubProductId,
        unit: "kg",
        price: "10",
      },
      user.email,
    );
    const inv = await createHubDocument("INVOICE", id, user.email);
    assert.ok(inv.number.startsWith("INV-" + a.code));
    assert.equal(
      (await readHubDocument("INVOICE", inv.id)).payload.grandTotal,
      "20.0000",
    );
    return doc;
  });
  assert.equal((await flushFactoryOutbox(a.id, id)).delivered, 4);
  assert.equal((await flushFactoryOutbox(a.id, id)).delivered, 0);
  assert.deepEqual(
    external.events.slice(before).map((e) => e.aggregate_version),
    [1, 2, 3, 1],
  );
  const attachment = external.events[before + 1].payload.attachments[0].id;
  for (const run of [runA, runB])
    await run(async (ctx) => {
      const { code } = ctx.factory;
      const client = await ctx.pool.connect();
      try {
        const evidence = await readHubDeliveryEvidence(
          delivery.id,
          attachment,
          wire.order.hubOrderId,
          wire.routeId,
          code,
          { client, schema: ctx.schema, code },
        );
        assert.equal(Boolean(evidence), run === runA);
        assert.equal(
          Boolean(await readHubDocument("DELIVERY_ORDER", delivery.id)),
          run === runA,
        );
      } finally {
        client.release();
      }
    }, false);
  await query(`UPDATE "${schema}".app_users SET is_active=false`);
  await assert.rejects(runA(assert.fail), { status: 403 });
  await query(`UPDATE "${schema}".app_users SET is_active=true`);
}
