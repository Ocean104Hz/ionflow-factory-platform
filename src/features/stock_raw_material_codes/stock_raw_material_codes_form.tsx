"use client";
import { businessFetch } from "@/src/lib/factory-path";

import {
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { Loader2, Save } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";

import { SelectField } from "@/src/components/factory/patterns";

import {
  blankStockRawMaterialCode,
  isStockRawMaterialCode,
  validateStockRawMaterialCodeInput,
  STOCK_RAW_MATERIAL_CODES_FIELDS,
  STOCK_RAW_MATERIAL_CODES_FIELD_LABELS,
  type StockRawMaterialCode,
  type StockRawMaterialCodeField,
  type StockRawMaterialCodeInput,
  type StockRawMaterialCodeValidationErrors,
} from "./stock_raw_material_codes_domain";

/* ---------------- Constants ---------------- */

const STOCK_API = "/api/stock/raw-material-codes";

const CSRF_COOKIE = "ionflow_factory_csrf";

const UNCERTAIN_SAVE =
  "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ";

const FIELD_PLACEHOLDERS: Record<
  StockRawMaterialCodeField,
  string
> = {
  code: "เช่น RM-1707",
  name: "กรอกชื่อวัตถุดิบ",
  category_code: "เช่น 1000",
  category_name: "กรอกชื่อกลุ่มวัตถุดิบ",
};

/* ---------------- Types ---------------- */

type Props = {
  material: StockRawMaterialCode | null;

  onSaved: (material: StockRawMaterialCode) => void;

  onCancel: (reloadRequired?: boolean) => void;
};

/* ---------------- API errors ---------------- */

class MaterialSaveError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "MaterialSaveError";
  }
}

/* ---------------- API helpers ---------------- */

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) =>
        entry.startsWith(`${CSRF_COOKIE}=`),
      );

    const token = cookie
      ? decodeURIComponent(
          cookie.slice(CSRF_COOKIE.length + 1),
        )
      : "";

    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return token;
    }
  } catch {
    // Do not submit a request without a valid CSRF token.
  }

  throw new MaterialSaveError(
    "กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token",
    true,
  );
}

function materialInput(
  material: StockRawMaterialCode,
): StockRawMaterialCodeInput {
  return {
    code: material.code,
    name: material.name,
    category_code: material.category_code,
    category_name: material.category_name,
  };
}

async function saveMaterial(
  input: StockRawMaterialCodeInput,
  previous: StockRawMaterialCode | null,
  isActive: boolean,
): Promise<StockRawMaterialCode> {
  const csrfToken = getCsrfToken();

  const action = previous
    ? "update"
    : "create";

  const body = previous
    ? {
        action,
        material: input,
        is_active: isActive,
        expected_updated_at: previous.updated_at,
      }
    : {
        action,
        material: input,
      };

  let response: Response;

  try {
    response = await businessFetch(STOCK_API, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",

      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfToken,
      },

      body: JSON.stringify(body),
    });
  } catch {
    throw new MaterialSaveError(
      UNCERTAIN_SAVE,
      true,
    );
  }

  const payload: unknown = await response
    .json()
    .catch(() => null);

  if (
    !response.ok ||
    !isRecord(payload) ||
    payload.ok !== true
  ) {
    const code =
      isRecord(payload) &&
      typeof payload.code === "string"
        ? payload.code
        : "";

    const message =
      isRecord(payload) &&
      typeof payload.message === "string"
        ? payload.message
        : UNCERTAIN_SAVE;

    const duplicateCreate =
      !previous &&
      response.status === 409 &&
      code === "MATERIAL_CODE_EXISTS";

    const reloadRequired =
      !duplicateCreate &&
      (
        response.ok ||
        response.status >= 500 ||
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404 ||
        response.status === 409
      );

    throw new MaterialSaveError(
      message,
      reloadRequired,
    );
  }

  if (
    payload.action !== action ||
    !isStockRawMaterialCode(payload.material) ||
    payload.material.code !== input.code ||
    payload.material.name !== input.name ||
    payload.material.category_code !== input.category_code ||
    payload.material.category_name !== input.category_name ||
    payload.material.is_active !==
      (previous ? isActive : true)
  ) {
    throw new MaterialSaveError(
      UNCERTAIN_SAVE,
      true,
    );
  }

  return payload.material;
}

/* ---------------- Form ---------------- */

export function StockRawMaterialCodesForm({
  material,
  onSaved,
  onCancel,
}: Props) {
  const formId = useId();

  const savingRef = useRef(false);

  const isCreate = material === null;

  const [draft, setDraft] =
    useState<StockRawMaterialCodeInput>(() =>
      material
        ? materialInput(material)
        : blankStockRawMaterialCode(),
    );

  const [isActive, setIsActive] = useState(
    material?.is_active ?? true,
  );

  const [errors, setErrors] =
    useState<StockRawMaterialCodeValidationErrors>(
      {},
    );

  const [saving, setSaving] = useState(false);

  const [saveError, setSaveError] = useState("");

  const [reloadRequired, setReloadRequired] =
    useState(false);

  const disabled =
    saving || reloadRequired;

  /* ---------------- Update fields ---------------- */

  function updateField(
    field: StockRawMaterialCodeField,
    value: string,
  ) {
    if (disabled) {
      return;
    }

    if (field === "code" && !isCreate) {
      return;
    }

    setDraft((previous) => ({
      ...previous,
      [field]: value,
    }));

    setErrors((previous) => {
      const next = { ...previous };

      delete next[field];

      return next;
    });

    setSaveError("");
  }

  /* ---------------- Validation ---------------- */

  function validate(): boolean {
    const nextErrors =
      validateStockRawMaterialCodeInput(draft);

    if (!/^RM-\d+$/.test(draft.code)) {
      nextErrors.code =
        "รหัสวัตถุดิบต้องขึ้นต้นด้วย RM- ตามด้วยตัวเลข";
    }

    if (
      material &&
      draft.code !== material.code
    ) {
      nextErrors.code =
        "ไม่สามารถเปลี่ยนรหัสวัตถุดิบเดิมได้";
    }

    setErrors(nextErrors);

    return Object.keys(nextErrors).length === 0;
  }

  /* ---------------- Save ---------------- */

  async function submit() {
    if (
      savingRef.current ||
      reloadRequired
    ) {
      return;
    }

    setSaveError("");

    if (!validate()) {
      return;
    }

    savingRef.current = true;

    setSaving(true);

    try {
      const saved = await saveMaterial(
        draft,
        material,
        isActive,
      );

      onSaved(saved);
    } catch (error) {
      if (error instanceof MaterialSaveError) {
        setSaveError(error.message);

        setReloadRequired(
          error.reloadRequired,
        );
      } else {
        setSaveError(UNCERTAIN_SAVE);

        setReloadRequired(true);
      }
    } finally {
      savingRef.current = false;

      setSaving(false);
    }
  }

  function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    void submit();
  }

  function handleCancel() {
    if (savingRef.current) {
      return;
    }

    onCancel(reloadRequired);
  }

  /* ---------------- Render ---------------- */

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          handleCancel();
        }
      }}
    >
      <DialogContent
        showCloseButton={!saving}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-2xl factory-itech-theme factory-stock-material-theme"
        onEscapeKeyDown={(event) => {
          if (savingRef.current) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (savingRef.current) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {isCreate
              ? "เพิ่มรหัสวัตถุดิบ"
              : "แก้ไขข้อมูลวัตถุดิบ"}
          </DialogTitle>

          <DialogDescription>
            จัดการข้อมูลทะเบียนรหัสวัตถุดิบกลาง
            สำหรับระบบ Stock
          </DialogDescription>
        </DialogHeader>

        <form
          id={formId}
          noValidate
          onSubmit={handleSubmit}
          className="space-y-5"
        >
          {/* Error message */}

          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {saveError}
            </div>
          )}

          {/* Material fields */}

          <div className="grid gap-4 sm:grid-cols-2">
            {STOCK_RAW_MATERIAL_CODES_FIELDS.map(
              (field) => {
                const fieldId = `${formId}-${field}`;

                const errorId = `${fieldId}-error`;

                const fullWidth =
                  field === "code" ||
                  field === "name";

                const readOnly =
                  field === "code" &&
                  !isCreate;

                return (
                  <div
                    key={field}
                    className={
                      fullWidth
                        ? "grid min-w-0 gap-2 sm:col-span-2"
                        : "grid min-w-0 gap-2"
                    }
                  >
                    <Label htmlFor={fieldId}>
                      {
                        STOCK_RAW_MATERIAL_CODES_FIELD_LABELS[
                          field
                        ]
                      }

                      <span className="text-destructive">
                        *
                      </span>
                    </Label>

                    <Input
                      id={fieldId}
                      name={field}
                      value={draft[field]}
                      placeholder={
                        FIELD_PLACEHOLDERS[field]
                      }
                      required
                      readOnly={readOnly}
                      disabled={disabled}
                      aria-invalid={Boolean(
                        errors[field],
                      )}
                      aria-describedby={
                        errors[field]
                          ? errorId
                          : readOnly
                            ? `${fieldId}-hint`
                            : undefined
                      }
                      className={
                        readOnly
                          ? "bg-muted text-muted-foreground"
                          : undefined
                      }
                      onChange={(event) =>
                        updateField(
                          field,
                          event.target.value,
                        )
                      }
                    />

                    {readOnly && (
                      <p
                        id={`${fieldId}-hint`}
                        className="text-xs text-muted-foreground"
                      >
                        ไม่สามารถเปลี่ยนรหัสวัตถุดิบเดิมได้
                      </p>
                    )}

                    {errors[field] && (
                      <p
                        id={errorId}
                        role="alert"
                        className="text-xs text-destructive"
                      >
                        {errors[field]}
                      </p>
                    )}
                  </div>
                );
              },
            )}
          </div>

          {/* Active status */}

          {!isCreate && (
            <SelectField
              selectContentClassName="factory-itech-theme"
              label="สถานะการใช้งาน"
              value={
                isActive
                  ? "ACTIVE"
                  : "INACTIVE"
              }
              disabled={disabled}
              options={[
                {
                  value: "ACTIVE",
                  label: "เปิดใช้งาน",
                },
                {
                  value: "INACTIVE",
                  label: "ปิดใช้งาน",
                },
              ]}
              onChange={(value) => {
                if (
                  value === "ACTIVE" ||
                  value === "INACTIVE"
                ) {
                  setIsActive(
                    value === "ACTIVE",
                  );

                  setSaveError("");
                }
              }}
            />
          )}

          {isCreate && (
            <p className="text-xs text-muted-foreground">
              วัตถุดิบใหม่จะถูกกำหนดสถานะเป็นเปิดใช้งาน
              โดยอัตโนมัติ
            </p>
          )}

          {/* Footer */}

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={handleCancel}
            >
              {reloadRequired
                ? "ปิดและโหลดข้อมูลใหม่"
                : "ยกเลิก"}
            </Button>

            <Button
              type="submit"
              disabled={disabled}
            >
              {saving ? (
                <Loader2
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
              ) : (
                <Save
                  aria-hidden="true"
                  className="size-4"
                />
              )}

              {saving
                ? "กำลังบันทึก..."
                : "บันทึกข้อมูล"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}