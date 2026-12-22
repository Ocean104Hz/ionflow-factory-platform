import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
const read = name => readFileSync(new URL("../src/features/raw-material-receiving/receiving-"+name+".tsx",import.meta.url),"utf8");
test("Receiving print uses saved history data and preserves delete handler",()=>{
 const history=read("history"), print=read("print"), paper=read("paper");
 assert.ok(history.includes("setPrintDocument(current => current ?? row)"));
 assert.ok(history.includes("document={printDocument}"));
 assert.ok(history.includes('action: "delete"'));
 assert.ok(print.includes("useReactToPrint("));
 assert.ok(print.includes("size: A4 portrait"));
 assert.ok(print.includes("<ReceivingPaper document={document}"));
 assert.ok(paper.includes("record.items.map"));
 assert.ok(paper.includes("itemAmountCents(item)"));
 assert.ok(paper.includes("record.amountTotal"));
 assert.ok(paper.includes("record.quantityByUnit"));
 for(const name of ["history","print","paper"]) assert.deepEqual(ts.createSourceFile(name+".tsx",read(name),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX).parseDiagnostics,[]);
});
