"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { MaterialIssueProductPickerModal } from "./material-issue-product-picker-modal";
import { SectionCard } from "@/src/components/factory/patterns";
import { Input } from "@/src/components/ui/input";
import { Button } from "@/src/components/ui/button";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { Label } from "@/src/components/ui/label";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { MasterSelect } from "@/src/features/master-data/master-select";

import type { MaterialIssueHeaderValues } from "./material-issue-domain";

type MaterialIssueHeaderProps = {
    documentNo?: string;
    editing: boolean;
    saving: boolean;
    onNumberApply: (reservation: NumberReservation) => void;
    values: MaterialIssueHeaderValues;
    onChange: (
        field: keyof MaterialIssueHeaderValues,
        value: string,
    ) => void;
};

export function MaterialIssueHeader({
    documentNo = "",
    editing,
    saving,
    onNumberApply,
    values,
    onChange,
}: MaterialIssueHeaderProps) {
    const [productPickerOpen, setProductPickerOpen] =
        useState(false);
    const [numberDialogOpen, setNumberDialogOpen] = useState(false);

    return (
        <SectionCard
            title="ข้อมูลใบเบิกจ่ายวัสดุ"
            className="relative z-20 overflow-visible"
        >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
                {/* วันที่ */}
                <div className="factory-itech-date-filter min-w-0">
                    <ThaiBuddhistDatePicker
                        label="วันที่"
                        value={values.issueDate}
                        onChange={(value) =>
                            onChange("issueDate", value)
                        }
                    />
                </div>

                {/* สถานที่ */}
                <MasterSelect
                    kind="sites"
                    label="สถานที่"
                    value={values.location}
                    onChange={(value) =>
                        onChange("location", value)
                    }
                    optional={false}
                />

                {/* เลขที่เอกสาร */}
                <div className="min-w-0 space-y-2">
                    <Label htmlFor="issue-document-no">เลขที่เอกสาร</Label>
                    <div className="flex min-w-0 items-center gap-2">
                        <Input id="issue-document-no" value={documentNo} placeholder="กดสร้างเลขเอกสาร" readOnly className="h-9 min-w-0 flex-1" />
                        {!editing && <DocumentNumberGeneratorDialog
                            type="material_issues"
                            date={values.issueDate}
                            open={numberDialogOpen}
                            onOpenChange={setNumberDialogOpen}
                            onApply={onNumberApply}
                            trigger={<Button type="button" variant="outline" disabled={saving} className="h-9 shrink-0 rounded-lg">สร้างเลข</Button>}
                        />}
                    </div>
                </div>

                {/* ชื่อผลิตภัณฑ์ */}
                <div className="space-y-2">
                    <Label htmlFor="issue-product-name">
                        ชื่อผลิตภัณฑ์
                    </Label>

                    <button
                        id="issue-product-name"
                        type="button"
                        aria-haspopup="dialog"
                        title={
                            values.productName ||
                            "คลิกเพื่อค้นหาผลิตภัณฑ์"
                        }
                        onClick={() => setProductPickerOpen(true)}
                        className="flex h-9 w-full min-w-0 items-center justify-between overflow-hidden rounded-md border border-input bg-transparent text-left text-sm shadow-xs transition-colors hover:bg-muted/50 focus-visible:border-muted-foreground focus-visible:outline-none"
                    >
                        <span
                            className={`min-w-0 flex-1 truncate px-3 ${
                                values.productName
                                    ? "text-foreground"
                                    : "text-muted-foreground"
                            }`}
                        >
                            {values.productName ||
                                "คลิกเพื่อค้นหาผลิตภัณฑ์"}
                        </span>

                        <span className="flex h-6 w-9 shrink-0 items-center justify-center border-l border-border text-muted-foreground">
                            <Search
                                className="size-4"
                                aria-hidden="true"
                            />
                        </span>
                    </button>

                    {productPickerOpen && (
                        <MaterialIssueProductPickerModal
                            selectedName={values.productName}
                            onSelect={(product) => {
                                onChange(
                                    "productName",
                                    product.item.name.trim(),
                                );

                                setProductPickerOpen(false);
                            }}
                            onClose={() =>
                                setProductPickerOpen(false)
                            }
                        />
                    )}
                </div>

                {/* จำนวน */}
                <div className="space-y-2">
                    <Label htmlFor="issue-quantity">
                        จำนวน
                    </Label>

                    <Input
                        id="issue-quantity"
                        type="number"
                        min="0"
                        step="any"
                        value={values.quantity}
                        placeholder="ระบุจำนวน"
                        onChange={(event) =>
                            onChange(
                                "quantity",
                                event.target.value,
                            )
                        }
                    />
                </div>

                {/* ฝ่าย */}
                <div className="space-y-2">
                    <Label htmlFor="issue-department">
                        ฝ่าย
                    </Label>

                    <Input
                        id="issue-department"
                        value={values.department}
                        placeholder="ระบุฝ่าย"
                        onChange={(event) =>
                            onChange(
                                "department",
                                event.target.value,
                            )
                        }
                    />
                </div>
            </div>
        </SectionCard>
    );
}