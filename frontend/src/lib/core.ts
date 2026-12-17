/* Shared helpers tolerant of backend field naming (camelCase or snake_case). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Rec = Record<string, any>;

/** First defined, non-empty value among keys. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function g(obj: Rec | null | undefined, ...keys: string[]): any {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}
export const str = (obj: Rec | null | undefined, ...keys: string[]): string => {
  const v = g(obj, ...keys);
  return v === undefined ? "" : String(v);
};
export const num = (obj: Rec | null | undefined, ...keys: string[]): number => {
  const v = Number(g(obj, ...keys));
  return Number.isFinite(v) ? v : 0;
};
export const arr = (v: unknown): Rec[] => {
  if (Array.isArray(v)) return v as Rec[];
  if (v && typeof v === "object") {
    const o = v as Rec;
    for (const k of ["data", "items", "results", "rows", "list"]) {
      if (Array.isArray(o[k])) return o[k] as Rec[];
    }
  }
  return [];
};
export const idOf = (o: Rec | null | undefined): string => str(o, "id", "_id", "uuid");

export const STAGES = [
  "applied", "application_review", "shortlisted", "round1_pending", "round1_completed",
  "round2_pending", "round2_completed", "hr_review", "selected", "rejected", "on_hold",
  "offer_released", "offer_accepted", "joined",
] as const;
export const stageLabel = (s: string) =>
  ({
    applied: "Applied", application_review: "Application Review", shortlisted: "Shortlisted",
    round1_pending: "Round 1 Pending", round1_completed: "Round 1 Completed",
    round2_pending: "Round 2 Pending", round2_completed: "Round 2 Completed",
    hr_review: "HR Review", selected: "Selected", rejected: "Rejected", on_hold: "On Hold",
    offer_released: "Offer Released", offer_accepted: "Offer Accepted", joined: "Joined",
  } as Record<string, string>)[s] || s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const pretty = (s: string) =>
  (s || "").replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function fmtDate(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
export function fmtDateTime(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
export const initials = (name: string) =>
  (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export const inr = (n: number) => (n ? "₹" + n.toLocaleString("en-IN") : "—");

export function salaryText(v: Rec): string {
  const s = str(v, "salary", "salaryRange", "salary_range");
  if (s) return s;
  const lo = num(v, "salaryMin", "salary_min", "minSalary");
  const hi = num(v, "salaryMax", "salary_max", "maxSalary");
  if (lo && hi) return `${inr(lo)} – ${inr(hi)} / month`;
  if (lo) return `From ${inr(lo)} / month`;
  return "Salary as per experience";
}

export const HR_ROLES = ["super_admin", "hr_admin", "hr_executive", "department_manager", "interviewer"];
export const roleLabel = (r: string) => pretty(r || "user");

export function parseCsv(text: string): Rec[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const split = (line: string) => {
    const out: string[] = []; let cur = ""; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ",") { out.push(cur.trim()); cur = ""; }
      else cur += c;
    }
    out.push(cur.trim()); return out;
  };
  const head = split(lines[0]).map((h) => h.replace(/\s+/g, ""));
  return lines.slice(1).map((l) => {
    const cells = split(l); const row: Rec = {};
    head.forEach((h, i) => { row[h] = cells[i] ?? ""; });
    return row;
  });
}

export function toCsv(rows: Rec[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const downloadCsv = (rows: Rec[], filename: string) =>
  saveBlob(new Blob(["\ufeff" + toCsv(rows)], { type: "text/csv;charset=utf-8" }), filename);

/* Minimal real .xlsx writer (store-only zip, inline strings) — no dependency. */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function downloadXlsx(rows: Rec[], filename: string) {
  const cols = rows.length ? Object.keys(rows[0]) : ["No data"];
  const cell = (v: unknown, col: number, row: number) => {
    const ref = `${String.fromCharCode(65 + (col % 26))}${col >= 26 ? String.fromCharCode(64 + Math.floor(col / 26)) : ""}${row}`;
    const s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
    return typeof v === "number"
      ? `<c r="${ref}"><v>${v}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(s)}</t></is></c>`;
  };
  const sheetRows = [cols, ...rows.map((r) => cols.map((c) => r[c]))]
    .map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(v, j, i + 1)).join("")}</row>`).join("");
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = enc.encode(content); const nameB = enc.encode(name); const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameB.length, true);
    chunks.push(new Uint8Array(local.buffer), nameB, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameB.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  saveBlob(new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[],
    { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}
