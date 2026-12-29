import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

// Execute the actual component bodies with a deterministic hook slot and
// inspect their JSX props. No browser, Next server or database needed.
function component(name,file="patterns"){
  const tree=ts.createSourceFile(file+".tsx",readFileSync("src/components/factory/"+file+".tsx","utf8"),
    ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const fn=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
  assert.ok(fn,name);
  const tags=new Set();
  function visit(n){
    if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){
      const tag=n.tagName.getText(tree);
      if(/^[A-Z]/.test(tag))tags.add(tag);
    }
    ts.forEachChild(n,visit);
  }
  visit(fn);
  const code=ts.transpileModule(fn.getText(tree),{fileName:"control.tsx",compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,
    jsxFactory:"element",jsxFragmentFactory:"Fragment"
  }}).outputText;
  let state;
  const exports={};
  const hooks={
    useId:()=>"filter", useState:initial=>[state??initial,v=>{state=typeof v==="function"?v(state??initial):v}],
    element:(tag,props,...children)=>({tag,props,children}), Fragment:"fragment"
  };
  new Function("exports",...Object.keys(hooks),...tags,code)(exports,...Object.values(hooks),...tags);
  return props=>{
    const nodes=[];
    function walk(n){if(Array.isArray(n))return n.forEach(walk);if(!n?.tag)return;nodes.push(n);n.children.forEach(walk)}
    walk(exports[name](props));
    return tag=>nodes.filter(n=>n.tag===tag);
  };
}

export function checkViews(workspace){
  assert.match(workspace,/\[tab, setTab\] = useState(?:<TabKey>)?\("history"\)/);
  assert.match(workspace,/<DocumentViewActions\s+showingForm=\{tab === "form"\}[\s\S]*?disabled=\{busy \|\| loading \|\| !!loadError\}[\s\S]*?onCreate=[\s\S]*?unsaved=[\s\S]*?onHistory=/);
  for (const tab of ["form","history"]) assert.ok(workspace.includes('tab === "' +tab+ '" &&'));
  const view=component("DocumentViewActions"),events=[];
  const props={onCreate:()=>events.push("create"),onHistory:()=>events.push("history")};
  assert.equal(view({...props,disabled:true})("Button")[0].props.disabled,true);
  view(props)("Button")[0].props.onClick();
  const dirty={...props,showingForm:true,unsaved:true};
  view(dirty)("Button")[0].props.onClick();
  assert.deepEqual(events,["create"]);
  const dialog=view(dirty)("LeaveFormDialog")[0].props;
  assert.equal(dialog.open,true);
  dialog.onOpenChange(false);
  assert.deepEqual(events,["create"]);
  view(dirty)("Button")[0].props.onClick();
  view(dirty)("LeaveFormDialog")[0].props.onConfirm();
  assert.deepEqual(events,["create","history"]);
}

export function checkFilters(history){
  assert.match(history,/<HistoryFilterBar[\s\S]*?from=\{filters.from\}[\s\S]*?to=\{filters.to\}/);
  for(const field of ["from","to"])assert.ok(history.includes('updateFilter("'+field+'", value)'));
  const view=component("HistoryFilterBar"),events=[];
  const props={search:"test",from:"",to:"",pageSize:10,onSearchChange:v=>events.push(v),
    onFromChange:v=>events.push(v),onToChange:v=>events.push(v),onPageSizeChange:v=>events.push(v)};
  const dates=()=>view(props)("ThaiBuddhistDatePicker").map(n=>n.props);
  const submit=()=>view(props)("form")[0].props.onSubmit({preventDefault(){}});
  assert.equal(dates().length,2);
  dates()[0].onChange("2026-12-02"); dates()[1].onChange("2026-12-01");
  assert.equal(view(props)("Button")[0].props.disabled,true);
  submit();assert.deepEqual(events,[]);
  dates()[1].onChange("2026-12-03");
  assert.deepEqual(dates().map(p=>p.value),["2026-12-02","2026-12-03"]);
  submit();assert.deepEqual(events,["test","2026-12-02","2026-12-03"]);
  view(props)("Button")[1].props.onClick();
  assert.deepEqual(events.slice(-3),["","",""]);
  view(props)("Select")[0].props.onValueChange("20");
  assert.equal(events.at(-1),20);
}

export function checkMenu(history){
  assert.match(history,/<DocumentHistoryActions\s/);
  const view=component("DocumentHistoryActions","row-action-menu"),events=[];
  const props=Object.fromEntries(["View","Print","Edit","Delete"].map(k=>["on"+k,()=>events.push(k)]));
  const entries=view(props)("DropdownMenuItem");
  assert.deepEqual(entries.map(n=>n.children.at(-1)),["ดูรายงาน","พิมพ์เอกสาร","แก้ไข","นำออก Excel","ลบเอกสาร"]);
  assert.equal(entries[3].props.disabled,true);
  assert.equal(entries[4].props.variant,"destructive");
  for(const i of [0,1,2,4]){assert.equal(entries[i].props.disabled,false);entries[i].props.onSelect()}
  assert.deepEqual(events,["View","Print","Edit","Delete"]);
  assert.deepEqual(view({...props,readOnly:true})("DropdownMenuItem").map(n=>n.children.at(-1)),["ดูรายงาน","พิมพ์เอกสาร","นำออก Excel"]);
  assert.equal(view({...props,disabled:true})("Button")[0].props.disabled,true);
}
