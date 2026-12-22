"use client";
import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { ReceivingPaper } from "./receiving-paper";
import type { SavedReceivingDocument } from "./receiving-mock-store";
const pageStyle = `
@page { size: A4 portrait; margin: 8mm 9mm; }
@media print {
 html, body { margin: 0 !important; padding: 0 !important; background: white !important; color: black !important; }
 .receiving-paper { width: 192mm; box-sizing: border-box; font-size: 10.5px; line-height: 1.35; color: black; background: white; overflow-wrap: anywhere; }
 .receiving-paper h1 { font-size: 15px; font-weight: 600; text-align: center; margin: 0 0 3mm; }
 .receiving-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 1mm 4mm; margin-bottom: 4mm; }
 .receiving-paper table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 9.5px; }
 .receiving-paper thead { display: table-header-group; }
 .receiving-paper tr { break-inside: avoid; }
 .receiving-paper th, .receiving-paper td { border: 0.5px solid black; padding: 1.5mm 1mm; vertical-align: top; }
 .receiving-paper th { text-align: center; }
 .receiving-paper td:nth-child(4), .receiving-paper td:nth-child(7), .receiving-paper td:nth-child(8) { text-align: right; }
 .receiving-summary { display: grid; grid-template-columns: 1fr 78mm; gap: 4mm; margin-top: 3mm; white-space: pre-wrap; }
 .receiving-summary p { border: 0.5px solid black; padding: 2mm; margin: 0; }
 .receiving-signers { width: 90mm; margin: 8mm 0 0 auto; break-inside: avoid; }
 .receiving-signers > div { display: grid; grid-template-columns: 34mm 1fr; gap: 2mm; margin-top: 5mm; align-items: end; }
 .receiving-signers > div > span:last-child { border-bottom: 0.5px solid black; min-height: 5mm; text-align: center; }
}
`;
export function ReceivingPrint({ document, onFinish }: { document: SavedReceivingDocument; onFinish: (error?: string) => void }) {
 const contentRef = useRef<HTMLDivElement>(null);
 const started = useRef(false);
 const finished = useRef(false);
 const finish = useCallback((error?: string) => { if (finished.current) return; finished.current = true; onFinish(error); }, [onFinish]);
 const print = useReactToPrint({ contentRef, pageStyle, ignoreGlobalStyles: true, documentTitle: document.header.documentNo, onAfterPrint: () => finish(), onPrintError: () => finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้") });
 useEffect(() => { const frame = window.requestAnimationFrame(() => { if (started.current) return; started.current = true; if (!contentRef.current) { finish("เอกสารยังไม่พร้อมพิมพ์"); return; } try { print(); } catch { finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"); } }); return () => window.cancelAnimationFrame(frame); }, [print, finish]);
 return <div hidden><div ref={contentRef}><ReceivingPaper document={document} /></div></div>;
}
