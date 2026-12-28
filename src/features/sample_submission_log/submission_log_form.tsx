"use client";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { Button } from "@/src/components/ui/button";
import { DocumentNumberGenerator } from "@/src/components/factory/document-number-generator";
import { SubmissionLogAttachments } from "./submission_log_attachments";
import { Input } from "@/src/components/ui/input";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { cn } from "@/src/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { thaiAddressOptions, useThaiAddress } from "@/src/lib/thai-address";
import { Textarea } from "@/src/components/ui/textarea";
import { Label } from "@/src/components/ui/label";
import { Checkbox } from "@/src/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/src/components/ui/radio-group";
import { SectionCard, StatusBadge } from "@/src/components/factory/patterns";
import {
  parseRequesterAddress,
  editRequesterAddress,
} from "./submission_log_address";
import {
  analysisItems,
  typeOptions,
  formOptions,
  setLogType,
  setLogForm,
  logTypeValue,
  logFormValue,
  logDate,
  labSampleNote,
  selectedAnalysis,
  type SubmissionLog,
  type LogErrors,
} from "./submission_log_domain";

// NAN_SAMPLE_LOG_CHECKBOX_V4
const squareChoiceClass = "relative rounded-none border-input data-[state=checked]:border-[#173b63] data-[state=checked]:bg-[#173b63] [&_svg]:hidden after:absolute after:left-1/2 after:top-1/2 after:hidden after:h-2.5 after:w-1.5 after:-translate-x-1/2 after:-translate-y-[60%] after:rotate-45 after:border-r-2 after:border-b-2 after:border-white after:content-[''] data-[state=checked]:after:block";

const NO_ADDRESS = "__none";

// NAN_SAMPLE_LOG_THAI_DATE_V5
export function SubmissionLogSections({
  row,
  onChange,
  errors = {},
  disabled = false,
  onNumberApply,
  onNumberClear,
}: {
  row: SubmissionLog;
  onChange?: (row: SubmissionLog) => void;
  errors?: LogErrors;
  disabled?: boolean;
  onNumberApply?: (reservation: NumberReservation) => void;
  onNumberClear?: () => void;
}) {
  const readOnly = !onChange,
    prefix = readOnly ? "read-log" : "log",
    q = row.quantity,
    rr = q.receive_result,
    staff = row.staff_section,
    address = parseRequesterAddress(row.requester_address);
  const thaiAddress = useThaiAddress(!readOnly);
  const addressOptions = thaiAddressOptions(thaiAddress.provinces ?? [], address.province, address.district);
  // Without the address list the four fields stay plain inputs.
  const pickAddress = !readOnly && !thaiAddress.failed;
  const patch = (value: Partial<SubmissionLog>) =>
    onChange?.({ ...row, ...value });
  const fieldError = (key: string) =>
    errors[key === "sample_code_info" ? "sample_code" : key] && (
      <p id={`log-error-${key}`} className="text-xs text-danger">
        {errors[key === "sample_code_info" ? "sample_code" : key]}
      </p>
    );
  function field(
    key: string,
    label: string,
    value: string,
    set: (v: string) => void,
    required = false,
    type = "text",
    multiline = false,
    options?: string[],
  ) {
    const id = `${prefix}-${key}`,
      issue = errors[key === "sample_code_info" ? "sample_code" : key];
    return (
      <div
        className={cn(
          "grid min-w-0 content-start gap-2",
          !readOnly && type === "date" && "[&>div>label]:leading-none",
          !readOnly && key === "sample_characteristics" && "sm:col-span-2",
          !readOnly && (key === "received_by" || key === "received_date") && "order-2",
          !readOnly && (key === "accepted_by" || key === "accepted_date") && "order-4",
        )}
        key={key}
        data-log-field={key}
        id={!readOnly && type === "date" ? id : undefined}
      >
        {readOnly ? (
          <p className="text-xs text-muted-foreground">{label}</p>
        ) : type === "date" ? null : (
          <Label htmlFor={id}>
            {label}
            {required && <span className="text-danger"> *</span>}
          </Label>
        )}
        {readOnly ? (
          <p className="whitespace-pre-wrap wrap-break-word text-sm">
            {type === "date" ? logDate(value) : value || "—"}
          </p>
        ) : type === "date" ? (
          <ThaiBuddhistDatePicker labelClassName="leading-none"
            label={required ? `${label} *` : label}
            value={value}
            onChange={(nextValue) => { if (!disabled) set(nextValue); }}
            error={issue}
            disabled={disabled}
          />
        ) : key === "doc_no" ? (
          <div className="flex min-w-0 items-center gap-2">
            <Input id={id} value={value} readOnly placeholder="กรุณาสร้างเลขเอกสาร" aria-required={required} aria-invalid={!!issue} aria-describedby={issue ? `log-error-${key}` : undefined} className="min-w-0" />
            {!row.id && onNumberApply && (value
              ? <Button type="button" variant="outline" disabled={disabled} className="shrink-0" onClick={onNumberClear}>ล้างเลข</Button>
              : <DocumentNumberGenerator type="sample_submission_log" date={row.doc_date ?? ""} disabled={disabled} onApply={onNumberApply} />)}
          </div>
        ) : options ? (
          <Select
            value={value || NO_ADDRESS}
            // Radix can report "" while the list changes; only real choices count.
            onValueChange={(next) => { if (next) set(next === NO_ADDRESS ? "" : next); }}
            disabled={disabled || (!options.length && !value)}
          >
            <SelectTrigger id={id} className="w-full bg-surface" aria-invalid={!!issue}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-72">
              <SelectItem value={NO_ADDRESS}>{key === "requester_province" && !thaiAddress.provinces ? "กำลังโหลด..." : `เลือก${label.replaceAll(" ", "")}`}</SelectItem>
              {/* A typed value from an older document stays selectable. */}
              {value && !options.includes(value) && <SelectItem value={value}>{value}</SelectItem>}
              {options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : key === "requester_zipcode" && pickAddress ? (
          <Input id={id} value={value} readOnly placeholder="—" />
        ) : multiline ? (
          <Textarea
            id={id}
            rows={!readOnly && key === "sample_name" ? 1 : 3}
            className={key === "sample_name" ? "min-h-9" : undefined}
            value={value}
            aria-required={required}
            aria-invalid={!!issue}
            aria-describedby={issue ? `log-error-${key}` : undefined}
            onChange={(e) => set(e.target.value)}
          />
        ) : (
          <Input
            id={id}
            type={type}
            inputMode={key === "quantity_amount" ? "decimal" : undefined}
            placeholder={key === "doc_no" ? "เช่น SA-0001" : key === "sample_code" ? "เช่น S-0001" : key === "requester_phone" ? "08x-xxx-xxxx" : key === "requester_email" ? "name@email.com" : key === "quantity_amount" ? "เช่น 1" : key === "quantity_packaging" ? "เช่น ถุง" : undefined}
            value={value}
            aria-required={required}
            aria-invalid={!!issue}
            aria-describedby={issue ? `log-error-${key}` : undefined}
            onChange={(e) => set(e.target.value)}
          />
        )}
        {(readOnly || type !== "date") && fieldError(key)}
      </div>
    );
  }
  function choice(
    key: string,
    label: string,
    value: string,
    options: readonly (readonly [string, string])[],
    set: (v: string) => void,
    optional = false,
  ) {
    const id = `${prefix}-${key}`;
    const items = options;
    return (
      <div className="min-w-0 space-y-3" key={key}>
        <p id={`${id}-label`} className="min-h-5 text-sm font-medium">
          {label}
          {!optional && !readOnly && <span className="text-danger"> *</span>}
        </p>
        <RadioGroup
          id={id}
          aria-labelledby={`${id}-label`}
          aria-required={!optional}
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? `log-error-${key}` : undefined}
          value={value}
          onValueChange={set}
          disabled={readOnly}
          className={readOnly ? "grid gap-3 sm:grid-cols-2" : "grid gap-2"}
        >
          {items.map(([v, text]) => (
            <Label
              htmlFor={`${id}-${v}`}
              key={v}
              className={cn("flex min-w-0 items-start gap-2 text-sm leading-relaxed", readOnly ? "rounded-lg border p-3" : "cursor-pointer py-1", readOnly && value === v && "border-primary/30 bg-primary/5")}
            >
              <RadioGroupItem
                id={`${id}-${v}`}
                value={v}
                className={cn("mt-0.5 disabled:opacity-100", !readOnly && squareChoiceClass)}
              />
              <span>{text}</span>
            </Label>
          ))}
        </RadioGroup>
        {fieldError(key)}
      </div>
    );
  }
  function sampleChoice(
    key: "sample_type" | "sample_form",
    label: string,
    value: string,
    options: readonly (readonly [string, string])[],
    set: (value: string) => void,
    otherDetail: string | null,
    setOtherDetail: (value: string) => void,
  ) {
    const id = `${prefix}-${key}`;
    const otherKey = `${key}_other`;

    return (
      <div className={readOnly ? "grid min-w-0 gap-3 lg:grid-cols-[11rem_minmax(0,1fr)]" : "grid min-w-0 gap-2"}>
        <p id={`${id}-label`} className="pt-2 text-sm font-medium">
          {label}
          {!readOnly && <span className="text-danger"> *</span>}
        </p>

        <div className="min-w-0 space-y-2">
          <RadioGroup
            id={id}
            aria-labelledby={`${id}-label`}
            aria-required
            aria-invalid={!!errors[key]}
            aria-describedby={errors[key] ? `log-error-${key}` : undefined}
            value={value}
            onValueChange={set}
            disabled={readOnly}
            className={readOnly ? "grid gap-2 sm:grid-cols-3" : "flex flex-wrap items-center gap-x-6 gap-y-2"}
          >
            {options.map(([option, text]) => (
              <div
                key={option}
                className={
                  option === "other"
                    ? readOnly ? "flex min-w-0 flex-wrap items-center gap-2 sm:col-span-3" : "flex w-full min-w-0 flex-wrap items-center gap-2"
                    : "min-w-0"
                }
              >
                <Label
                  htmlFor={`${id}-${option}`}
                  className={[
                    "flex min-w-0 items-center gap-2 text-sm",
                    readOnly ? "rounded-lg border px-3 py-2" : "py-1",
                    option === "other" ? "shrink-0" : readOnly ? "h-full w-full" : "",
                    readOnly && value === option ? "border-primary/30 bg-primary/5" : "",
                    !readOnly ? "cursor-pointer" : "",
                  ].join(" ")}
                >
                  <RadioGroupItem
                    id={`${id}-${option}`}
                    value={option}
                    className={cn("disabled:opacity-100", !readOnly && squareChoiceClass)}
                  />
                  <span>{text}</span>
                </Label>

                {option === "other" &&
                  value === "other" &&
                  (readOnly ? (
                    <span className="text-sm">{otherDetail || "-"}</span>
                  ) : (
                    <Input
                      id={`${prefix}-${otherKey}`}
                      value={otherDetail ?? ""}
                      onChange={(event) => setOtherDetail(event.target.value)}
                      placeholder="กรุณาระบุรายละเอียด"
                      aria-label={`${label} อื่น ๆ`}
                      aria-required
                      aria-invalid={!!errors[otherKey]}
                      aria-describedby={
                        errors[otherKey] ? `log-error-${otherKey}` : undefined
                      }
                      className={cn("min-w-48 flex-1", !readOnly && "max-w-xl")}
                    />
                  ))}
              </div>
            ))}
          </RadioGroup>

          {fieldError(key)}
          {value === "other" && fieldError(otherKey)}
        </div>
      </div>
    );
  }
  const requesterEmail = field(
    "requester_email", "อีเมล", row.requester_email,
    (requester_email) => patch({ requester_email }), false, "email",
  );
  return (
    <div className={cn("min-w-0 space-y-4 wrap-anywhere", !readOnly && "**:data-[slot=card]:gap-0 **:data-[slot=card]:rounded-xl **:data-[slot=card]:bg-white **:data-[slot=card]:py-0 **:data-[slot=card]:shadow-sm **:data-[slot=card-header]:border-b **:data-[slot=card-header]:px-4 **:data-[slot=card-header]:py-3 **:data-[slot=card-content]:p-4")}>
      {/* NAN_SUBMISSION_LOG_ICON_FORM_V1 */}
      <SectionCard title={readOnly ? "ข้อมูลเอกสาร" : "แบบบันทึกการนำส่งตัวอย่างวิเคราะห์"} subtitle={readOnly ? undefined : "กรอกข้อมูลให้ครบตามแบบฟอร์ม"}>
        <div className={readOnly ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]"}>
          {field(
            "doc_no",
            "เอกสารเลขที่",
            row.doc_no,
            (doc_no) => patch({ doc_no }),
            true,
          )}
          {field(
            "sample_code",
            "รหัสตัวอย่าง",
            row.sample_code,
            (sample_code) => patch({ sample_code }),
            true,
          )}
          {/* NAN_SAMPLE_LOG_DEFAULT_DATES_V6 */}
          {field(
            "doc_date",
            "วันที่เอกสาร",
            row.doc_date ?? "",
            (doc_date) => patch({ doc_date }),
            false,
            "date",
          )}
        </div>
      </SectionCard>
      <SectionCard title={readOnly ? "รายละเอียดผู้นำส่งตัวอย่าง" : "ข้อมูลผู้ส่งตัวอย่าง"} subtitle={readOnly ? undefined : "ชื่อ-ที่อยู่-ติดต่อ"}>
        <div className={readOnly ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>
          {field(
            "requester_name",
            "ชื่อผู้ส่ง",
            row.requester_name,
            (requester_name) => patch({ requester_name }),
            true,
          )}
          {field(
            "requester_phone",
            "เบอร์โทร",
            row.requester_phone,
            (requester_phone) => patch({ requester_phone }),
            false,
            "tel",
          )}
          {readOnly && requesterEmail}
          <div className={readOnly ? "sm:col-span-2 xl:col-span-3" : "sm:col-span-2"}>
            {field(
              "requester_address",
              "รายละเอียดที่อยู่",
              address.detail,
              (value) =>
                patch({
                  requester_address: editRequesterAddress(
                    row.requester_address,
                    "detail",
                    value,
                  ),
                }),
              false,
              "text",
              true,
            )}
          </div>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {field("requester_province", "จังหวัด", address.province, (value) =>
            patch({
              requester_address: editRequesterAddress(
                row.requester_address,
                "province",
                value,
              ),
            }),
            false,
            "text",
            false,
            pickAddress ? addressOptions.provinces : undefined,
          )}
          {field(
            "requester_district",
            "อำเภอ / เขต",
            address.district,
            (value) =>
              patch({
                requester_address: editRequesterAddress(
                  row.requester_address,
                  "district",
                  value,
                ),
              }),
            false,
            "text",
            false,
            pickAddress ? addressOptions.districts : undefined,
          )}
          {field(
            "requester_subdistrict",
            "ตำบล / แขวง",
            address.subdistrict,
            (value) =>
              patch({
                requester_address: editRequesterAddress(
                  editRequesterAddress(
                    row.requester_address,
                    "subdistrict",
                    value,
                  ),
                  "zipcode",
                  addressOptions.zipcodeOf(value),
                ),
              }),
            false,
            "text",
            false,
            pickAddress ? addressOptions.subdistricts : undefined,
          )}
          {field(
            "requester_zipcode",
            "รหัสไปรษณีย์",
            address.zipcode,
            (value) =>
              patch({
                requester_address: editRequesterAddress(
                  row.requester_address,
                  "zipcode",
                  value,
                ),
              }),
          )}
        </div>
        {!readOnly && <div className="mt-4">{requesterEmail}</div>}
      </SectionCard>
      <SectionCard title={readOnly ? "รายละเอียดตัวอย่าง" : "ข้อมูลตัวอย่าง"} subtitle={readOnly ? undefined : "รหัส / ชื่อ / ลักษณะ / ประเภท"}>
        <div className="grid gap-4 sm:grid-cols-2">
          {!readOnly && (
            <div className="grid min-w-0 content-start gap-2">
              <Label htmlFor="log-sample-code-display">รหัสตัวอย่าง</Label>
              <Input id="log-sample-code-display" value={row.sample_code} readOnly placeholder="อ้างอิงจากข้อมูลเอกสาร" />
            </div>
          )}
          {field(
            "sample_name",
            "ชื่อตัวอย่าง",
            row.sample_name,
            (sample_name) => patch({ sample_name }),
            true,
            "text",
            true,
          )}
          {field(
            "sample_characteristics",
            "ลักษณะตัวอย่าง",
            row.sample_characteristics,
            (sample_characteristics) => patch({ sample_characteristics }),
            false,
            "text",
            true,
          )}
        </div>
        <div className="mt-5 space-y-5">
          {sampleChoice(
            "sample_type",
            "ประเภทตัวอย่าง",
            logTypeValue(row),
            typeOptions,
            (value) => onChange?.(setLogType(row, value)),
            row.sample_type.other_detail,
            (other_detail) =>
              patch({
                sample_type: { ...row.sample_type, other_detail },
              }),
          )}
          {sampleChoice(
            "sample_form",
            "ชนิด",
            logFormValue(row),
            formOptions,
            (value) => onChange?.(setLogForm(row, value)),
            row.sample_form.other_detail,
            (other_detail) =>
              patch({
                sample_form: { ...row.sample_form, other_detail },
              }),
          )}
        </div>
      </SectionCard>
      <SectionCard
        title="รายการตรวจวิเคราะห์"
        subtitle="เลือกได้หลายรายการ ตามรายการอ้างอิง iCON ทั้ง 32 ข้อ"
        action={
          <StatusBadge tone="info">{`เลือก ${selectedAnalysis(row).length} / 32 รายการ`}</StatusBadge>
        }
      >
        <div
          id={`${prefix}-requested_items`}
          role="group"
          aria-label="รายการตรวจวิเคราะห์ 32 ข้อ"
          aria-describedby={
            errors.requested_items ? "log-error-requested_items" : undefined
          }
          tabIndex={-1}
          className={readOnly ? [
            "grid grid-flow-col grid-cols-1 gap-3",
            "grid-rows-[repeat(32,auto)]",
            "sm:grid-cols-2 sm:grid-rows-[repeat(16,auto)]",
            "lg:grid-cols-3 lg:grid-rows-[repeat(11,auto)]",
          ].join(" ") : "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"}
        >
          {analysisItems.map(([key, label], index) => (
            <Label
              key={key}
              htmlFor={`${prefix}-analysis-${key}`}
              className={cn("flex min-w-0 items-start gap-2 rounded-lg border text-sm leading-relaxed", readOnly ? "gap-3 p-3" : "cursor-pointer px-3 py-2 hover:bg-muted/30", row.requested_items[key] && "border-primary/30 bg-primary/5")}
            >
              <Checkbox
                id={`${prefix}-analysis-${key}`}
                checked={row.requested_items[key]}
                disabled={readOnly}
                className={cn("mt-0.5 disabled:opacity-100", !readOnly && "rounded-none border-input data-[state=checked]:bg-[#173b63] data-[state=checked]:border-[#173b63]")}
                onCheckedChange={(v) =>
                  patch({
                    requested_items: {
                      ...row.requested_items,
                      [key]: v === true,
                    },
                  })
                }
              />
              <span>
                {readOnly && `${index + 1}. `}{label}
              </span>
            </Label>
          ))}
        </div>
        {fieldError("requested_items")}
        {row.requested_items.other && (
          <div className="mt-4">
            {field(
              "analysis_other",
              "รายละเอียดรายการวิเคราะห์อื่น ๆ",
              row.requested_items.other_detail,
              (other_detail) =>
                patch({
                  requested_items: { ...row.requested_items, other_detail },
                }),
              true,
            )}
          </div>
        )}
      </SectionCard>
      <SectionCard title={readOnly ? "ปริมาณและการรับผลทดสอบ" : "การรับผลการทดสอบ"} subtitle={readOnly ? undefined : "ปริมาณตัวอย่าง / วิธีรับผลการทดสอบ"}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(
            "quantity_amount",
            "ปริมาณตัวอย่าง (ตามที่ระบุ)",
            q.amount,
            (amount) => patch({ quantity: { ...q, amount } }),
            true,
          )}
          {field(
            "quantity_packaging",
            "ภาชนะบรรจุ",
            q.packaging,
            (packaging) => patch({ quantity: { ...q, packaging } }),
            true,
          )}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">กิโลกรัม / กรัม</p>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          {labSampleNote}
        </p>
        <div className={readOnly ? "mt-5 grid gap-5 lg:grid-cols-2" : "mt-5 grid gap-5 rounded-lg border p-4 lg:grid-cols-2"}>
          {choice(
            "sample_return",
            "การรับคืนตัวอย่าง",
            rr.sample_return
              ? "sample_return"
              : rr.not_return
                ? "not_return"
                : "",
            [
              ["sample_return", "ขอรับคืนตัวอย่าง"],
              ["not_return", "ไม่รับคืนตัวอย่าง"],
            ],
            (v) =>
              patch({
                quantity: {
                  ...q,
                  receive_result: {
                    ...rr,
                    sample_return: v === "sample_return",
                    not_return: v === "not_return",
                  },
                },
              }),
          )}
          {choice(
            "result_delivery",
            "วิธีรับผลทดสอบ",
            rr.pick_up ? "pick_up" : rr.mail ? "mail" : "",
            [
              ["pick_up", "มารับด้วยตัวเอง"],
              ["mail", "ไปรษณีย์"],
            ],
            (v) =>
              patch({
                quantity: {
                  ...q,
                  receive_result: {
                    ...rr,
                    pick_up: v === "pick_up",
                    mail: v === "mail",
                  },
                },
              }),
          )}
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          รายงานผลการทดสอบจัดทำเป็นฉบับภาษาไทยเท่านั้น
          เว้นแต่รายการวิเคราะห์เป็นภาษาอังกฤษ
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {field(
            "sender_name",
            "ชื่อผู้ส่งตัวอย่าง",
            row.sender_sign.signer_name,
            (signer_name) =>
              patch({ sender_sign: { ...row.sender_sign, signer_name } }),
            true,
          )}
          {field(
            "sender_date",
            "วันที่",
            row.sender_sign.signed_date,
            (signed_date) =>
              patch({ sender_sign: { ...row.sender_sign, signed_date } }),
            true,
            "date",
          )}
        </div>
      </SectionCard>
      <SectionCard
        title="สำหรับเจ้าหน้าที่"
        subtitle="กรอกเมื่อเจ้าหน้าที่รับตัวอย่างหรือตรวจรับงาน"
        className={readOnly ? "border-primary/20 bg-muted/20" : undefined}
        contentClassName={readOnly ? undefined : "grid gap-4 sm:grid-cols-2"}
      >
        <div className={readOnly ? "grid gap-5 lg:grid-cols-2" : "contents"}>
          <div className={readOnly ? "space-y-3" : "order-1 grid gap-3 rounded-lg border p-4 sm:col-span-2 lg:grid-cols-2"}>
            {choice(
              "sample_condition",
              "สภาพตัวอย่าง",
              staff.sample_condition.normal
                ? "normal"
                : staff.sample_condition.abnormal
                  ? "abnormal"
                  : "unset",
              [
                ["normal", "ปกติ"],
                ["abnormal", "ผิดปกติ"],
              ],
              (v) =>
                patch({
                  staff_section: {
                    ...staff,
                    sample_condition: {
                      ...staff.sample_condition,
                      normal: v === "normal",
                      abnormal: v === "abnormal",
                    },
                  },
                }),
              true,
            )}
            {staff.sample_condition.abnormal &&
              field(
                "abnormal_detail",
                "รายละเอียดความผิดปกติ",
                staff.sample_condition.abnormal_detail,
                (abnormal_detail) =>
                  patch({
                    staff_section: {
                      ...staff,
                      sample_condition: {
                        ...staff.sample_condition,
                        abnormal_detail,
                      },
                    },
                  }),
                true,
                "text",
                true,
              )}
          </div>
          <div className={readOnly ? "space-y-3" : "order-3 grid gap-3 rounded-lg border p-4 sm:col-span-2 lg:grid-cols-2"}>
            {choice(
              "job_acceptance",
              readOnly ? "" : "การรับงาน",
              staff.job_acceptance.accepted
                ? "accepted"
                : staff.job_acceptance.rejected
                  ? "rejected"
                  : "unset",
              [
                ["accepted", "พร้อมรับงาน"],
                ["rejected", "ไม่พร้อมรับงาน"],
              ],
              (v) =>
                patch({
                  staff_section: {
                    ...staff,
                    job_acceptance: {
                      ...staff.job_acceptance,
                      accepted: v === "accepted",
                      rejected: v === "rejected",
                    },
                  },
                }),
              true,
            )}
            {staff.job_acceptance.rejected &&
              field(
                "reject_reason",
                "เหตุผลที่ไม่พร้อมรับงาน",
                staff.job_acceptance.reject_reason,
                (reject_reason) =>
                  patch({
                    staff_section: {
                      ...staff,
                      job_acceptance: {
                        ...staff.job_acceptance,
                        reject_reason,
                      },
                    },
                  }),
                true,
                "text",
                true,
              )}
          </div>
        </div>
        <div className={readOnly ? "mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" : "contents"}>
          {field(
            "received_by",
            "ลงชื่อผู้รับตัวอย่าง",
            staff.received_by,
            (received_by) =>
              patch({ staff_section: { ...staff, received_by } }),
          )}
          {field(
            "received_date",
            "วันที่",
            staff.received_date,
            (received_date) =>
              patch({ staff_section: { ...staff, received_date } }),
            false,
            "date",
          )}
          {field(
            "accepted_by",
            "ลงชื่อผู้ทบทวน",
            staff.accepted_by,
            (accepted_by) =>
              patch({ staff_section: { ...staff, accepted_by } }),
          )}
          {field(
            "accepted_date",
            "วันที่",
            staff.accepted_date,
            (accepted_date) =>
              patch({ staff_section: { ...staff, accepted_date } }),
            false,
            "date",
          )}
        </div>
      </SectionCard>
      {!readOnly && (
        <SubmissionLogAttachments
          documentId={row.id}
          items={row.attachments ?? []}
          disabled={disabled}
          onChange={(attachments) => patch({ attachments })}
        />
      )}
    </div>
  );
}
