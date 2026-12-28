"use client";

import { businessFetch } from "@/src/lib/factory-path";
import { useEffect, useRef, useState } from "react";
import { numberMatchesDraft, canApplyNumberDate, type NumberReservation } from "@/src/lib/document-number/contract";
import { Save } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { PageHeader, DocumentViewActions } from "@/src/components/factory/patterns";
import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogAction,
    AlertDialogCancel,
} from "@/src/components/ui/alert-dialog";

import { MaterialIssueHeader } from "./material-issue-header";
import { MaterialIssueItems } from "./material-issue-items";
import { MaterialIssueSigners } from "./material-issue-signers";
import { MaterialIssueHistory } from "./material-issue-history";
import { MaterialIssueDetailModal } from "./material-issue-detail-modal";
import { MaterialIssuePrint } from "./material-issue-print";

import {
    createEmptyMaterialIssueDraft,
    createEmptyMaterialIssueItem,
    type MaterialIssueDraft,
    type MaterialIssueHeaderValues,
    type MaterialIssueItem,
    type MaterialIssueSignersValues,
    type MaterialIssueRecord,
} from "./material-issue-domain";

type PendingFormAction =
    | { type: "new" }
    | { type: "edit"; record: MaterialIssueRecord };

function isObject(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

function hasStringFields(
    value: unknown,
    fields: readonly string[],
): boolean {
    return (
        isObject(value) &&
        fields.every((field) => typeof value[field] === "string")
    );
}

function isMaterialIssueRecord(
    value: unknown,
): value is MaterialIssueRecord {
    return (
        isObject(value) &&
        typeof value.id === "string" &&
        typeof value.documentNo === "string" &&
        typeof value.version === "string" &&
        /^[1-9]\d*$/.test(value.version) &&
        hasStringFields(value.header, [
            "location",
            "productName",
            "quantity",
            "issueDate",
            "department",
        ]) &&
        hasStringFields(value.signers, [
            "requestedBy",
            "issuedBy",
            "inspectedBy",
        ]) &&
        Array.isArray(value.items) &&
        value.items.every((item: unknown) =>
            hasStringFields(item, [
                "id",
                "materialCode",
                "materialName",
                "quantity",
                "unit",
            ]) &&
            isObject(item) &&
            typeof item.isDamaged === "boolean" &&
            typeof item.isAdditional === "boolean",
        )
    );
}

async function readApiData<T>(
    response: Response,
    validate: (value: unknown) => value is T,
    fallback: string,
): Promise<T> {
    const result: unknown = await response.json();

    if (!response.ok || !isObject(result) || result.ok !== true) {
        throw new Error(
            isObject(result) && typeof result.message === "string"
                ? result.message
                : fallback,
        );
    }

    if (!validate(result.data)) {
        throw new Error(
            "ข้อมูลตอบกลับจากระบบไม่ถูกต้อง กรุณาโหลดหน้าใหม่",
        );
    }

    return result.data;
}

async function getCsrfToken(): Promise<string> {
    const response = await fetch("/api/auth/csrf", {
        cache: "no-store",
    });

    const result: unknown = await response.json();

    if (
        !response.ok ||
        !isObject(result) ||
        result.ok !== true ||
        typeof result.csrfToken !== "string" ||
        !result.csrfToken
    ) {
        throw new Error("ไม่สามารถยืนยันคำขอได้");
    }

    return result.csrfToken;
}

async function fetchRecord(
    id: string,
): Promise<MaterialIssueRecord> {
    const response = await businessFetch(
        `/api/material-issues?id=${encodeURIComponent(id)}`,
        { cache: "no-store" },
    );

    return readApiData(
        response,
        (value): value is MaterialIssueRecord =>
            isMaterialIssueRecord(value) && value.id === id,
        "โหลดเอกสารไม่สำเร็จ",
    );
}

export function MaterialIssueWorkspace() {
    const [tab, setTab] = useState("history");
    const [records, setRecords] = useState<MaterialIssueRecord[]>([]);
    const [saving, setSaving] = useState(false);
    const [connected, setConnected] = useState(false);

    const savingRef = useRef(false);

    const [header, setHeader] = useState<MaterialIssueHeaderValues>(
        () => createEmptyMaterialIssueDraft().header,
    );

    const [items, setItems] = useState<MaterialIssueItem[]>(
        () => createEmptyMaterialIssueDraft().items,
    );

    const [signers, setSigners] = useState<MaterialIssueSignersValues>(
        () => createEmptyMaterialIssueDraft().signers,
    );

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingVersion, setEditingVersion] = useState<string | null>(null);
    const [documentNo, setDocumentNo] = useState("");
    const [numberReservation, setNumberReservation] = useState<NumberReservation | null>(null);
    const [baselineDocumentNo, setBaselineDocumentNo] = useState("");

    const [viewRecordId, setViewRecordId] = useState<string | null>(null);
    const [printRecord, setPrintRecord] = useState<MaterialIssueRecord | null>(null);
    const printLock = useRef(false);
    const [pendingAction, setPendingAction] = useState<PendingFormAction | null>(null);

    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    const [baseline, setBaseline] = useState(
        () => JSON.stringify(createEmptyMaterialIssueDraft()),
    );

    const nextRowId = useRef(4);

    useEffect(() => {
        const controller = new AbortController();

        async function loadRecords() {
            try {
                const response = await businessFetch("/api/material-issues", {
                    cache: "no-store",
                    signal: controller.signal,
                });

                const data = await readApiData(
                    response,
                    (value): value is MaterialIssueRecord[] =>
                        Array.isArray(value) &&
                        value.every(isMaterialIssueRecord),
                    "โหลดประวัติไม่สำเร็จ",
                );

                if (!controller.signal.aborted) {
                    setRecords(data);
                    setConnected(true);
                }
            } catch (error: unknown) {
                if (controller.signal.aborted) return;

                setConnected(false);

                setError(
                    error instanceof Error
                        ? error.message
                        : "โหลดประวัติไม่สำเร็จ",
                );
            }
        }

        void loadRecords();

        return () => controller.abort();
    }, []);

    function handleNumberApply(reservation: NumberReservation): void {
        if (savingRef.current || editingId) return;
        if (!canApplyNumberDate(header.issueDate, reservation.documentDate)) {
            setError("วันที่เอกสารไม่ตรงกับเลขที่จอง");
            return;
        }
        setHeader(previous => ({ ...previous, issueDate: reservation.documentDate }));
        setDocumentNo(reservation.documentNo);
        setNumberReservation(reservation);
        clearMessages();
    }

    async function handleSave(): Promise<void> {
        if (savingRef.current) return;

        clearMessages();

        if (!editingId && !numberMatchesDraft(numberReservation, documentNo, header.issueDate, numberReservation?.warehouseCode ?? "")) {
            setError("กรุณาสร้างเลขเอกสารใหม่ก่อนบันทึก");
            return;
        }

        const requiredFields = [
            { label: "เลขที่เอกสาร", value: documentNo },
            { label: "วันที่", value: header.issueDate },
            { label: "สถานที่", value: header.location },
            { label: "ชื่อผลิตภัณฑ์", value: header.productName },
            { label: "จำนวน", value: header.quantity },
            { label: "ฝ่าย", value: header.department },
        ];

        const missingFields = requiredFields.filter(
            (field) => !field.value.trim(),
        );

        if (missingFields.length > 0) {
            setError(
                `กรุณากรอกข้อมูลให้ครบถ้วน: ${missingFields
                    .map((field) => field.label)
                    .join(", ")}`,
            );

            return;
        }

        if (
            !Number.isFinite(Number(header.quantity)) ||
            Number(header.quantity) <= 0
        ) {
            setError("จำนวนผลิตภัณฑ์ต้องมากกว่า 0");
            return;
        }

        if (!connected) {
            setError("กรุณาโหลดข้อมูลจากระบบให้สำเร็จก่อนบันทึก");
            return;
        }

        if (editingId && !editingVersion) {
            setError("กรุณาเปิดเอกสารใหม่ก่อนแก้ไข");
            return;
        }

        savingRef.current = true;
        setSaving(true);

        try {
            const csrfToken = await getCsrfToken();

            const response = await businessFetch(
                editingId
                    ? `/api/material-issues?id=${encodeURIComponent(editingId)}`
                    : "/api/material-issues",
                {
                    method: editingId ? "PUT" : "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-csrf-token": csrfToken,
                    },
                    body: JSON.stringify({
                        documentNo: documentNo.trim(),
                        header,
                        items,
                        signers,
                        ...(editingId ? { version: editingVersion } : { reservationId: numberReservation?.id }),
                    }),
                },
            );

            const record = await readApiData(
                response,
                (value): value is MaterialIssueRecord =>
                    isMaterialIssueRecord(value) &&
                    (!editingId || value.id === editingId),
                "บันทึกเอกสารไม่สำเร็จ",
            );

            setRecords((previous) => [
                record,
                ...previous.filter((entry) => entry.id !== record.id),
            ]);

            resetForm();
            setConnected(true);

            setMessage(
                editingId
                    ? "แก้ไขใบเบิกจ่ายวัสดุสำเร็จ"
                    : "บันทึกใบเบิกจ่ายวัสดุสำเร็จ",
            );

            setTab("history");
        } catch (error: unknown) {
            setError(
                error instanceof Error
                    ? error.message
                    : "บันทึกเอกสารไม่สำเร็จ",
            );
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    const currentDraft: MaterialIssueDraft = {
        header,
        items,
        signers,
    };

    const hasUnsavedChanges =
        JSON.stringify(currentDraft) !== baseline ||
        documentNo !== baselineDocumentNo;

    const editingRecord = records.find(
        (record) => record.id === editingId,
    );

    const viewedRecord = records.find(
        (record) => record.id === viewRecordId,
    );

    function clearMessages(): void {
        setMessage("");
        setError("");
    }

    function handleHeaderChange(
        field: keyof MaterialIssueHeaderValues,
        value: string,
    ): void {
        if (savingRef.current) return;

        if (!editingId && field === "issueDate" && value !== header.issueDate) {
            setDocumentNo("");
            setNumberReservation(null);
        }
        setHeader((previous) => ({
            ...previous,
            [field]: value,
        }));

        clearMessages();
    }

    function handleItemChange(
        id: string,
        field: Exclude<keyof MaterialIssueItem, "id">,
        value: string | boolean,
    ): void {
        if (savingRef.current) return;

        setItems((previous) =>
            previous.map((item) =>
                item.id === id
                    ? {
                          ...item,
                          // ชำรุด กับ เบิกเพิ่ม เลือกได้อย่างเดียวต่อรายการ
                          ...(value === true && { isDamaged: false, isAdditional: false }),
                          [field]: value,
                      }
                    : item,
            ),
        );

        clearMessages();
    }

    function handleAddItem(): void {
        if (savingRef.current) return;

        const id = `row-${nextRowId.current}`;

        nextRowId.current += 1;

        setItems((previous) => [
            ...previous,
            createEmptyMaterialIssueItem(id),
        ]);

        clearMessages();
    }

    function handleRemoveItem(id: string): void {
        if (savingRef.current) return;

        setItems((previous) => {
            if (previous.length <= 1) {
                return previous;
            }

            return previous.filter((item) => item.id !== id);
        });

        clearMessages();
    }

    function handleSignersChange(
        field: keyof MaterialIssueSignersValues,
        value: string,
    ): void {
        if (savingRef.current) return;

        setSigners((previous) => ({
            ...previous,
            [field]: value,
        }));

        clearMessages();
    }

    function resetForm(): void {
        const draft = createEmptyMaterialIssueDraft();

        setHeader(draft.header);
        setItems(draft.items);
        setSigners(draft.signers);

        setEditingId(null);
        setEditingVersion(null);
        setDocumentNo("");
        setBaselineDocumentNo("");
        setNumberReservation(null);

        setBaseline(JSON.stringify(draft));

        nextRowId.current = 4;

        setTab("form");
        clearMessages();
    }

    function openRecord(record: MaterialIssueRecord): void {
        const copiedRecord = structuredClone(record);

        const draft: MaterialIssueDraft = {
            header: copiedRecord.header,
            items:
                copiedRecord.items.length > 0
                    ? copiedRecord.items
                    : [createEmptyMaterialIssueItem("row-1")],
            signers: copiedRecord.signers,
        };

        setHeader(draft.header);
        setItems(draft.items);
        setSigners(draft.signers);

        setEditingId(record.id);
        setEditingVersion(record.version);
        setDocumentNo(record.documentNo);
        setBaselineDocumentNo(record.documentNo);
        setNumberReservation(null);

        setBaseline(JSON.stringify(draft));

        const highestRowId = Math.max(
            0,
            ...draft.items.map((item) => {
                const match = /^row-(\d+)$/.exec(item.id);
                return match ? Number(match[1]) : 0;
            }),
        );

        nextRowId.current = highestRowId + 1;

        setTab("form");
        clearMessages();
    }

    function requestNewDocument(): void {
        if (savingRef.current) return;

        if (hasUnsavedChanges) {
            setPendingAction({ type: "new" });
            return;
        }

        resetForm();
    }

    async function handleEditRecord(
        record: MaterialIssueRecord,
    ): Promise<void> {
        if (savingRef.current) return;

        clearMessages();

        savingRef.current = true;
        setSaving(true);

        try {
            const latest = await fetchRecord(record.id);

            setRecords((previous) =>
                previous.map((entry) =>
                    entry.id === latest.id ? latest : entry,
                ),
            );

            if (hasUnsavedChanges) {
                setPendingAction({
                    type: "edit",
                    record: latest,
                });

                return;
            }

            openRecord(latest);
        } catch (error: unknown) {
            setError(
                error instanceof Error
                    ? error.message
                    : "เปิดเอกสารไม่สำเร็จ",
            );
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    function confirmPendingAction(): void {
        if (savingRef.current || !pendingAction) return;

        if (pendingAction.type === "new") {
            resetForm();
        } else {
            openRecord(pendingAction.record);
        }

        setPendingAction(null);
    }

    async function handleViewRecord(
        record: MaterialIssueRecord,
    ): Promise<void> {
        if (savingRef.current) return;

        clearMessages();

        savingRef.current = true;
        setSaving(true);

        try {
            const latest = await fetchRecord(record.id);

            setRecords((previous) =>
                previous.map((entry) =>
                    entry.id === latest.id ? latest : entry,
                ),
            );

            setViewRecordId(latest.id);
        } catch (error: unknown) {
            setError(
                error instanceof Error
                    ? error.message
                    : "โหลดรายละเอียดไม่สำเร็จ",
            );
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    async function handlePrintRecord(record: MaterialIssueRecord): Promise<void> {
        if (savingRef.current || printLock.current) return;
        printLock.current = true;
        savingRef.current = true;
        setSaving(true);
        clearMessages();
        setViewRecordId(null);
        try {
            const latest = await fetchRecord(record.id);
            setPrintRecord(latest);
        } catch (error: unknown) {
            printLock.current = false;
            setError(error instanceof Error ? error.message : "โหลดเอกสารสำหรับพิมพ์ไม่สำเร็จ");
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    function finishPrint(error?: string): void {
        printLock.current = false;
        setPrintRecord(null);
        if (error) setError(error);
    }

    async function handleDeleteRecord(
        record: MaterialIssueRecord,
    ): Promise<void> {
        if (savingRef.current) return;

        clearMessages();

        if (editingId === record.id && hasUnsavedChanges) {
            setError("กรุณายกเลิกข้อมูลที่กำลังแก้ไขก่อนลบเอกสาร");
            return;
        }

        savingRef.current = true;
        setSaving(true);

        try {
            const csrfToken = await getCsrfToken();

            const response = await businessFetch(
                `/api/material-issues?id=${encodeURIComponent(record.id)}`,
                {
                    method: "DELETE",
                    headers: {
                        "Content-Type": "application/json",
                        "x-csrf-token": csrfToken,
                    },
                    body: JSON.stringify({
                        version: record.version,
                    }),
                },
            );

            await readApiData(
                response,
                (value): value is { id: string } =>
                    isObject(value) && value.id === record.id,
                "ลบเอกสารไม่สำเร็จ",
            );

            setRecords((previous) =>
                previous.filter((entry) => entry.id !== record.id),
            );

            if (viewRecordId === record.id) {
                setViewRecordId(null);
            }

            if (editingId === record.id) {
                resetForm();
            }

            setTab("history");
            setMessage("ลบใบเบิกจ่ายวัสดุสำเร็จ");
        } catch (error: unknown) {
            setError(
                error instanceof Error
                    ? error.message
                    : "ลบเอกสารไม่สำเร็จ",
            );
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    return (
        <div className="factory-itech-theme min-w-0 space-y-5">
            {tab === "form" && editingRecord && (
              <DocumentEditBanner
                documentNumber={editingRecord.documentNo}
                unsaved={hasUnsavedChanges}
                disabled={saving}
                onCancel={() => {
                  resetForm();
                  setTab("history");
                }}
              />
            )}
            <PageHeader
                title="ใบเบิกจ่ายวัสดุ"
                description="จัดการเอกสารใบเบิกจ่ายวัสดุ"
                actions={
                    <DocumentViewActions
                        showingForm={tab === "form"}
                        disabled={saving}
                        onCreate={requestNewDocument}
                        unsaved={hasUnsavedChanges}
                        onHistory={() => {
                            if (savingRef.current || saving) return;
                            setTab("history");
                        }}
                    />
                }
            />

            {message && (
                <div
                    role="status"
                    className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary"
                >
                    {message}
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                >
                    {error}
                </div>
            )}

            <div className="min-w-0 space-y-4">
                {tab === "form" && (
                    <div className="min-w-0 space-y-5">
                        <MaterialIssueHeader
                            documentNo={documentNo}
                            editing={Boolean(editingId)}
                            saving={saving}
                            onNumberApply={handleNumberApply}
                            values={header}
                            onChange={handleHeaderChange}
                        />

                        <MaterialIssueItems
                            items={items}
                            onChange={handleItemChange}
                            onAdd={handleAddItem}
                            onRemove={handleRemoveItem}
                        />

                        <MaterialIssueSigners
                            values={signers}
                            onChange={handleSignersChange}
                        />

                        <div className="no-print flex flex-wrap items-center justify-end gap-3">
                            <Button
                                type="button"
                                onClick={handleSave}
                                disabled={saving}
                            >
                                <Save className="size-4" />
                                {saving ? "กำลังบันทึก..." : "บันทึก"}
                            </Button>
                        </div>
                    </div>
                )}

                {tab === "history" && (
                    <MaterialIssueHistory
                        records={records}
                        onView={handleViewRecord}
                        onPrint={handlePrintRecord}
                        onEdit={handleEditRecord}
                        onDelete={handleDeleteRecord}
                    />
                )}
            </div>

            <AlertDialog
                open={pendingAction !== null}
                onOpenChange={(open) => {
                    if (!open) setPendingAction(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ละทิ้งข้อมูลที่ยังไม่บันทึก?
                        </AlertDialogTitle>

                        <AlertDialogDescription>
                            ข้อมูลที่กำลังกรอกหรือแก้ไขอยู่จะถูกล้าง
                            หากยังไม่ได้บันทึก
                            การสลับแท็บเพียงอย่างเดียวจะไม่ล้างข้อมูล
                        </AlertDialogDescription>
                    </AlertDialogHeader>

                    <AlertDialogFooter>
                        <AlertDialogCancel>
                            กลับไปแก้ไข
                        </AlertDialogCancel>

                        <AlertDialogAction onClick={confirmPendingAction}>
                            ยืนยันละทิ้งข้อมูล
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {printRecord && <MaterialIssuePrint record={printRecord} onFinish={finishPrint} />}

            {viewedRecord && (
                <MaterialIssueDetailModal
                    key={viewedRecord.id}
                    record={viewedRecord}
                    onPrint={handlePrintRecord}
                    onClose={() => setViewRecordId(null)}
                />
            )}
        </div>
    );
}
