import type { HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { priorities, statuses, type Equipment, type Repair } from "./repair-domain";

export const repairExport = (equipment: readonly Equipment[]): HistoryExport<Repair> => ({
  fileName: "Repair-Request",
  documentNo: (row) => row.number,
  exportRows: (row) => {
    const machine = equipment.find((item) => item.id === row.equipmentId);
    return [{
      "เลขที่ใบแจ้งซ่อม": row.number,
      "วันที่แจ้ง": formatThaiDate(row.requestDate),
      "รหัสอุปกรณ์": machine?.code,
      "เครื่องจักร / อุปกรณ์": machine?.name,
      "อาการเสีย": row.title,
      "รายละเอียด": row.description,
      "ผู้แจ้ง": row.requester,
      "แผนก": row.department,
      "ความเร่งด่วน": priorities[row.priority],
      "ผู้รับผิดชอบ": row.technician,
      "สถานะ": statuses[row.status],
    }];
  },
});

export const equipmentExport = (requests: readonly Repair[]): HistoryExport<Equipment> => ({
  fileName: "Equipment",
  documentNo: (row) => row.code,
  exportRows: (row) => {
    const dates = requests.filter((request) => request.equipmentId === row.id).map((request) => request.requestDate).sort();
    return [{
      "รหัส": row.code,
      "ชื่ออุปกรณ์": row.name,
      "ประเภท": row.type,
      "โรงงาน": row.site,
      "ตำแหน่ง": row.location,
      "สายการผลิต": row.line,
      "สถานะทะเบียน": row.active ? "เปิดใช้งาน" : "ปิดใช้งาน",
      "จำนวนงานซ่อม": dates.length,
      "แจ้งซ่อมล่าสุด": formatThaiDate(dates.at(-1)),
    }];
  },
});
