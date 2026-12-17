/* eslint-disable react-hooks/set-state-in-effect -- page data loading effects */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, downloadFromApi, getMode } from "../services/api";
import { assetUrl } from "../services/config";
import { exportRows, useFetch, useList } from "../components/adminShared";
import { AdminShell, Avatar, Badge, Bar, ColumnChart, Donut, Empty, ErrorBox, Field, Loading, Modal, Pagination, Score, useToast } from "../components/ui";
import { STAGES, arr, downloadCsv, fmtDate, fmtDateTime, g, idOf, num, parseCsv, stageLabel, str } from "../lib/core";
import type { Rec } from "../lib/core";

const cName = (c: Rec) => str(c, "fullName", "full_name", "name", "candidateName");
const cStage = (c: Rec) => str(c, "currentStage", "current_stage", "stage", "status");
const chartRows = (v: unknown, labelKeys: string[]): { label: string; count: number }[] =>
  arr(v).map((r) => ({ label: str(r, ...labelKeys) || "—", count: num(r, "count", "value", "total", "applications", "c") }));

/* ================= Dashboard ================= */
export function AdminDashboard() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [deptId, setDeptId] = useState("");
  const [vacId, setVacId] = useState("");
  const { list: departments } = useList("/departments");
  const { list: vacancies } = useList("/vacancies");
  const qs = new URLSearchParams();
  if (from) qs.set("from", from); if (to) qs.set("to", to);
  if (deptId) qs.set("departmentId", deptId); if (vacId) qs.set("vacancyId", vacId);
  const { data, loading, error, load } = useFetch<Rec>(`/dashboard/overview${qs.toString() ? `?${qs}` : ""}`);
  const stats: Rec = (g(data, "stats") || g(data, "totals") || data || {}) as Rec;
  const charts: Rec = (g(data, "charts") || {}) as Rec;
  const funnel = chartRows(g(charts, "funnel") || g(charts, "funnelByStage"), ["label", "stage"]).map((r) => ({ ...r, label: stageLabel(r.label) }));
  const statusDist = chartRows(g(charts, "stageDistribution") || g(charts, "statusDistribution", "status_distribution"), ["label", "stage"])
    .filter((r) => r.count > 0).map((r) => ({ ...r, label: stageLabel(r.label) }));
  const statCards: [string, number, string][] = [
    ["Total candidates", num(stats, "totalCandidates", "candidates"), "in selected period"],
    ["Applications", num(stats, "totalApplications", "applications"), `${num(stats, "todayApplications")} today`],
    ["Open vacancies", num(stats, "openVacancies", "vacancies"), `${num(stats, "totalOpenings")} openings`],
    ["Departments", num(stats, "departments", "activeDepartments"), "active departments"],
    ["Interviews scheduled", num(stats, "interviewsScheduled", "scheduledInterviews"), `${num(stats, "interviewsCompleted", "completedInterviews")} completed`],
    ["Selected / Joined", num(stats, "selected"), `${num(stats, "joined")} joined`],
    ["Pending HR decisions", num(stats, "pendingHrDecisions"), `${num(stats, "underReview")} under review`],
    ["Shortlisted / Rejected", num(stats, "shortlisted"), `${num(stats, "rejected")} rejected`],
  ];
  return (
    <AdminShell title="HR Dashboard" sub="Hiring across every department — applications, interviews, selection and joining."
      actions={<><Link className="btn ghost small" to="/admin/reports">Reports</Link><Link className="btn small" to="/admin/vacancies">+ New vacancy</Link></>}>
      <div className="filter-bar">
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Department">
          <select value={deptId} onChange={(e) => setDeptId(e.target.value)}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}
          </select>
        </Field>
        <Field label="Vacancy">
          <select value={vacId} onChange={(e) => setVacId(e.target.value)}>
            <option value="">All vacancies</option>
            {vacancies.map((v) => <option key={idOf(v)} value={idOf(v)}>{str(v, "title", "name")}</option>)}
          </select>
        </Field>
        {(from || to || deptId || vacId) && <button className="btn ghost small" onClick={() => { setFrom(""); setTo(""); setDeptId(""); setVacId(""); }}>Clear filters</button>}
      </div>
      {loading ? <Loading label="Loading dashboard…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
        <>
          <div className="stat-grid" style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
            {statCards.map(([label, value, sub]) => (
              <div className="stat" key={label}><span>{label}</span><strong>{value.toLocaleString("en-IN")}</strong><small>{sub}</small></div>
            ))}
          </div>
          <div className="admin-grid">
            <section className="panel">
              <h3>Applications — last 14 days</h3>
              <ColumnChart data={chartRows(g(charts, "applicationsOverTime", "applications_over_time"), ["label", "date"])} />
            </section>
            <section className="panel">
              <h3>Stage distribution</h3>
              {statusDist.length ? <Donut data={statusDist.slice(0, 6)} /> : <Empty title="No applications yet" />}
            </section>
          </div>
          <div className="admin-grid">
            <section className="panel">
              <h3>Department-wise applications</h3>
              <div className="pipe-list">
                {chartRows(g(charts, "departmentWise", "department_wise"), ["label", "department", "departmentName", "department_name"]).slice(0, 10).map((r, i, all) => (
                  <div className="pipe-row" key={r.label + i}><span>{r.label}</span><Bar value={r.count} max={Math.max(1, ...all.map((x) => x.count))} /><b>{r.count}</b></div>
                ))}
              </div>
            </section>
            <section className="panel">
              <h3>Vacancy-wise applications</h3>
              <div className="pipe-list">
                {chartRows(g(charts, "vacancyWise", "vacancy_wise"), ["label", "vacancy", "vacancyTitle", "vacancy_title"]).map((r, i, all) => (
                  <div className="pipe-row" key={r.label + i}><span>{r.label}</span><Bar value={r.count} max={Math.max(1, ...all.map((x) => x.count))} /><b>{r.count}</b></div>
                ))}
              </div>
            </section>
          </div>
          <div className="admin-grid">
            <section className="panel">
              <h3>Hiring funnel</h3>
              <div className="pipe-list">
                {funnel.map((r, i, all) => (
                  <div className="pipe-row" key={r.label + i}><span>{r.label}</span><Bar value={r.count} max={Math.max(1, ...all.map((x) => x.count))} /><b>{r.count}</b></div>
                ))}
              </div>
            </section>
            <section className="panel">
              <h3>Monthly trend & completion</h3>
              <ColumnChart data={chartRows(g(charts, "monthlyTrend", "monthly_trend"), ["label", "month"])} height={120} />
              <div className="pipe-list" style={{ marginTop: "1rem" }}>
                {chartRows(g(charts, "completionRate", "completion_rate"), ["label"]).map((r, i, all) => (
                  <div className="pipe-row" key={r.label + i}><span>{r.label}</span><Bar value={r.count} max={Math.max(1, ...all.map((x) => x.count))} /><b>{r.count}</b></div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </AdminShell>
  );
}

/* ================= Candidates ================= */
export function AdminCandidates() {
  const { toast, ok, err } = useToast();
  const [search, setSearch] = useState("");
  const [deptId, setDeptId] = useState("");
  const [stage, setStage] = useState("");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [selected, setSelected] = useState<Rec | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const { list: departments } = useList("/departments");
  const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
  if (search) qs.set("search", search);
  if (deptId) qs.set("departmentId", deptId);
  if (stage) qs.set("stage", stage);
  if (source) qs.set("source", source);
  const { data, loading, error, load } = useFetch<Rec>(`/candidates?${qs}`);
  const rows = arr(data);
  const total = num(data, "total") || rows.length;

  async function doExport(format: "csv" | "xlsx") {
    try {
      const msg = await exportRows({
        apiPath: `/candidates/export?format=${format}`, filenameBase: "candidates", format,
        demoRows: async () => arr(await api.get("/candidates/export")),
      });
      ok(msg);
    } catch (e) { err(e instanceof Error ? e.message : "Export failed."); }
  }

  return (
    <AdminShell title="Candidates" sub="Search, filter, review profiles, import and export candidate records."
      actions={<>
        <button className="btn ghost small" onClick={() => void doExport("csv")}>Export CSV</button>
        <button className="btn ghost small" onClick={() => void doExport("xlsx")}>Export Excel</button>
        <button className="btn ghost small" onClick={() => setShowImport(true)}>Import CSV</button>
        <button className="btn small" onClick={() => setShowAdd(true)}>+ Add candidate</button>
      </>}>
      {toast}
      <div className="filter-bar">
        <div className="field grow"><span>Search</span><input className="input" type="search" placeholder="Name, mobile, email, code or role…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <Field label="Department"><select value={deptId} onChange={(e) => { setDeptId(e.target.value); setPage(1); }}><option value="">All</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
        <Field label="Stage"><select value={stage} onChange={(e) => { setStage(e.target.value); setPage(1); }}><option value="">All stages</option>{STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></Field>
        <Field label="Source"><select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }}><option value="">All</option>{["Job page", "Walk-in", "Referral", "AI Interview", "Campus", "Job portal", "Village camp", "Import"].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Sort"><select value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="score">Highest score</option><option value="name">Name A–Z</option></select></Field>
      </div>
      {loading ? <Loading label="Loading candidates…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : rows.length === 0 ? <Empty title="No candidates match" text="Try clearing filters, or add/import candidates." action={<button className="btn" onClick={() => { setSearch(""); setDeptId(""); setStage(""); setSource(""); }}>Clear filters</button>} />
        : (
          <section className="panel no-pad">
            <div className="table-wrap"><table>
              <thead><tr><th>Candidate</th><th>Role / Department</th><th>Experience</th><th>Score</th><th>Stage</th><th>Source</th><th>Applied</th><th></th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={idOf(c)} className="clickable" onClick={() => setSelected(c)}>
                    <td><div className="match-row"><Avatar name={cName(c)} photo={assetUrl(str(c, "photoUrl", "photo_url", "candidate_photo_url"))} /><div><strong>{cName(c)}</strong><small>{str(c, "candidateCode", "candidate_code")} · {str(c, "phone")}</small></div></div></td>
                    <td>{str(c, "appliedRole", "vacancyTitle", "vacancy_title", "role", "preferredDepartmentName", "preferred_department_name") || "—"}<span className="cell-sub">{str(c, "departmentName", "department_name", "department", "preferred_department_name")}</span></td>
                    <td>{num(c, "experienceYears", "experience_years")} yrs<span className="cell-sub">{str(c, "education")}</span></td>
                    <td><Score value={g(c, "score", "matchScore", "match_score") === undefined ? null : num(c, "score", "matchScore", "match_score")} /></td>
                    <td><Badge value={cStage(c)} /></td>
                    <td>{str(c, "source")}</td>
                    <td>{fmtDate(g(c, "createdAt", "created_at"))}</td>
                    <td><button className="btn ghost small" onClick={(e) => { e.stopPropagation(); setSelected(c); }}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} />
          </section>
        )}
      {selected && <CandidateDrawer candidate={selected} onClose={() => setSelected(null)} onChanged={() => { void load(); }} notify={{ ok, err }} />}
      {showAdd && <AddCandidateModal departments={departments} onClose={() => setShowAdd(false)} onDone={() => { setShowAdd(false); ok("Candidate added."); void load(); }} notifyErr={err} />}
      {showImport && <ImportModal onClose={() => setShowImport(false)} onDone={(msg) => { setShowImport(false); ok(msg); void load(); }} notifyErr={err} />}
    </AdminShell>
  );
}

function CandidateDrawer({ candidate, onClose, onChanged, notify }: {
  candidate: Rec; onClose: () => void; onChanged: () => void;
  notify: { ok: (t: string) => void; err: (t: string) => void };
}) {
  const [c, setC] = useState<Rec>(candidate);
  const [timeline, setTimeline] = useState<Rec[]>([]);
  const [docs, setDocs] = useState<Rec[]>(arr(g(candidate, "documents")));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadDetail = useCallback(async () => {
    try {
      const [fresh, tl, dc] = await Promise.all([
        api.get(`/candidates/${idOf(candidate)}`),
        api.get(`/candidates/${idOf(candidate)}/timeline`).catch(() => []),
        api.get(`/candidates/${idOf(candidate)}/documents`).catch(() => arr(g(candidate, "documents"))),
      ]);
      setC(fresh as Rec); setTimeline(arr(tl)); setDocs(arr(dc));
    } catch { /* keep list data */ }
  }, [candidate]);
  useEffect(() => { void loadDetail(); }, [loadDetail]);

  async function moveStage(stage: string) {
    const appId = str(c, "applicationId", "application_id");
    if (!appId) { notify.err("No application linked to this candidate yet."); return; }
    setBusy(true);
    try {
      await api.patch(`/applications/${appId}/stage`, { stage });
      notify.ok(`Moved to ${stageLabel(stage)}.`);
      await loadDetail(); onChanged();
    } catch (e) { notify.err(e instanceof Error ? e.message : "Stage change failed."); }
    finally { setBusy(false); }
  }
  async function uploadDoc(file: File) {
    setBusy(true);
    try {
      const form = new FormData(); form.append("document", file); form.append("name", file.name); form.append("type", "Document");
      await api.post(`/candidates/${idOf(c)}/documents`, form);
      notify.ok("Document uploaded.");
      await loadDetail();
    } catch (e) { notify.err(e instanceof Error ? e.message : "Upload failed."); }
    finally { setBusy(false); }
  }
  async function downloadDoc(doc: Rec) {
    try {
      if (getMode() === "real") {
        await downloadFromApi(`/candidates/${idOf(c)}/documents/${idOf(doc)}/download`, str(doc, "name") || "document");
      } else {
        const res = await api.get(`/candidates/${idOf(c)}/documents/${idOf(doc)}/download`) as Rec;
        const blob = new Blob([String(res.content || "")], { type: str(res, "mime") || "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = str(res, "name") || str(doc, "name") || "document.txt";
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 3000);
      }
      notify.ok("Document downloaded.");
    } catch (e) { notify.err(e instanceof Error ? e.message : "Download failed."); }
  }

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label={`Candidate ${cName(c)}`} onClick={(e) => e.stopPropagation()}>
        <button className="drawer-close" aria-label="Close" onClick={onClose}>✕</button>
        <Avatar name={cName(c)} photo={assetUrl(str(c, "photoUrl", "photo_url", "candidate_photo_url"))} />
        <h2 style={{ marginTop: ".7rem" }}>{cName(c)}</h2>
        <p className="muted">{str(c, "candidateCode", "candidate_code")} · {str(c, "appliedRole", "vacancyTitle")} · {str(c, "departmentName", "department")}</p>
        <div className="toolbar-row"><Badge value={cStage(c)} /><Score value={g(c, "score", "matchScore") === undefined ? null : num(c, "score", "matchScore")} /><span className="muted small">AI recommendation — HR decides</span></div>

        <h3 className="panel-sub">Move stage</h3>
        <div className="toolbar-row">
          <select className="input" defaultValue={cStage(c)} id="stage-select" aria-label="New stage">
            {STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
          </select>
          <button className="btn small" disabled={busy} onClick={() => void moveStage((document.getElementById("stage-select") as HTMLSelectElement).value)}>Update stage</button>
          <button className="btn ghost small" onClick={() => setEditing(!editing)}>{editing ? "Cancel edit" : "Edit profile"}</button>
        </div>

        {editing ? (
          <EditCandidateForm candidate={c} onDone={async () => { setEditing(false); notify.ok("Profile updated."); await loadDetail(); onChanged(); }} notifyErr={notify.err} />
        ) : (
          <dl className="drawer-dl">
            {([
              ["Mobile", str(c, "phone")], ["Email", str(c, "email") || "—"],
              ["Age / Gender", `${g(c, "age") ?? "—"} / ${str(c, "gender") || "—"}`],
              ["Blood group", str(c, "bloodGroup", "blood_group") || "—"],
              ["Town", str(c, "city") || "—"], ["Address", str(c, "address") || "—"],
              ["Education", str(c, "education") || "—"],
              ["Experience", `${num(c, "experienceYears", "experience_years")} years`],
              ["Previous company", str(c, "previousCompany", "previous_company") || "—"],
              ["Skills", arr(g(c, "skills")).join(", ") || "—"],
              ["Expected salary", g(c, "expectedSalary", "expected_salary") ? `₹${num(c, "expectedSalary", "expected_salary").toLocaleString("en-IN")}` : "—"],
              ["Notice period", str(c, "noticePeriod", "notice_period") || "—"],
              ["Shift preference", str(c, "shiftPreference", "shift_preference") || "—"],
              ["Languages", str(c, "languages") || "—"],
              ["Source", str(c, "source") || "—"],
              ["Applied", fmtDate(g(c, "createdAt", "created_at"))],
            ] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        )}

        <h3 className="panel-sub">Documents</h3>
        {docs.length === 0 ? <p className="muted">No documents uploaded yet.</p> : docs.map((d) => (
          <div className="doc-row" key={idOf(d)}>
            <div><strong>{str(d, "name", "fileName")}</strong><span className="cell-sub">{str(d, "type")} · {fmtDate(g(d, "uploadedAt", "createdAt"))}</span></div>
            <button className="btn ghost small" onClick={() => void downloadDoc(d)}>Download</button>
          </div>
        ))}
        <input ref={fileRef} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadDoc(f); e.target.value = ""; }} />
        <button className="btn ghost small" style={{ marginTop: ".8rem" }} disabled={busy} onClick={() => fileRef.current?.click()}>+ Upload document</button>

        <h3 className="panel-sub">Timeline</h3>
        {timeline.length === 0 ? <p className="muted">No timeline events yet.</p> : (
          <ol className="timeline">
            {timeline.map((t, i) => (
              <li key={idOf(t) || i}><strong>{str(t, "title", "action", "stage")}</strong>
                <span>{str(t, "description", "details", "note")}</span><br />
                <small>{fmtDateTime(g(t, "at", "createdAt", "created_at"))}</small></li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}

function EditCandidateForm({ candidate, onDone, notifyErr }: { candidate: Rec; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    fullName: cName(candidate), phone: str(candidate, "phone"), email: str(candidate, "email"),
    city: str(candidate, "city"), education: str(candidate, "education"),
    experienceYears: String(num(candidate, "experienceYears", "experience_years")),
    previousCompany: str(candidate, "previousCompany", "previous_company"),
    expectedSalary: String(g(candidate, "expectedSalary") ?? ""), noticePeriod: str(candidate, "noticePeriod"),
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.fullName.trim().length < 3) return notifyErr("Name is too short.");
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ""))) return notifyErr("Enter a valid 10-digit mobile.");
    setBusy(true);
    try {
      await api.put(`/candidates/${idOf(candidate)}`, {
        ...form, experienceYears: Number(form.experienceYears) || 0,
        expectedSalary: form.expectedSalary ? Number(form.expectedSalary) : null,
      });
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Update failed."); }
    finally { setBusy(false); }
  }
  return (
    <form className="form-grid" style={{ marginTop: "1rem" }} onSubmit={submit}>
      <Field label="Full name"><input value={form.fullName} onChange={(e) => set("fullName", e.target.value)} /></Field>
      <div className="form-2">
        <Field label="Mobile"><input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="Email"><input value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Town"><input value={form.city} onChange={(e) => set("city", e.target.value)} /></Field>
        <Field label="Education"><input value={form.education} onChange={(e) => set("education", e.target.value)} /></Field>
        <Field label="Experience (years)"><input type="number" min={0} value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} /></Field>
        <Field label="Previous company"><input value={form.previousCompany} onChange={(e) => set("previousCompany", e.target.value)} /></Field>
        <Field label="Expected salary"><input type="number" min={0} value={form.expectedSalary} onChange={(e) => set("expectedSalary", e.target.value)} /></Field>
        <Field label="Notice period"><input value={form.noticePeriod} onChange={(e) => set("noticePeriod", e.target.value)} /></Field>
      </div>
      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

function AddCandidateModal({ departments, onClose, onDone, notifyErr }: { departments: Rec[]; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({ fullName: "", phone: "", email: "", departmentId: "", education: "", experienceYears: "0", source: "Walk-in" });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.fullName.trim().length < 3) return notifyErr("Enter the candidate's full name.");
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ""))) return notifyErr("Enter a valid 10-digit mobile.");
    setBusy(true);
    try {
      await api.post("/candidates", { ...form, experienceYears: Number(form.experienceYears) || 0, consent: true });
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Could not add candidate."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title="Add candidate" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Full name *"><input required value={form.fullName} onChange={(e) => set("fullName", e.target.value)} /></Field>
        <div className="form-2">
          <Field label="Mobile *"><input required value={form.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="Email"><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <Field label="Department"><select value={form.departmentId} onChange={(e) => set("departmentId", e.target.value)}><option value="">Select…</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
          <Field label="Education"><input value={form.education} onChange={(e) => set("education", e.target.value)} /></Field>
          <Field label="Experience (years)"><input type="number" min={0} value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} /></Field>
          <Field label="Source"><select value={form.source} onChange={(e) => set("source", e.target.value)}>{["Walk-in", "Referral", "Campus", "Job portal", "Village camp"].map((s) => <option key={s}>{s}</option>)}</select></Field>
        </div>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Adding…" : "Add candidate"}</button></div>
      </form>
    </Modal>
  );
}

function ImportModal({ onClose, onDone, notifyErr }: { onClose: () => void; onDone: (msg: string) => void; notifyErr: (t: string) => void }) {
  const [preview, setPreview] = useState<Rec[]>([]);
  const [rows, setRows] = useState<Rec[]>([]);
  const [busy, setBusy] = useState(false);
  async function onFile(file: File) {
    try {
      const parsed = parseCsv(await file.text());
      if (!parsed.length) return notifyErr("No data rows found. Use the template columns: Name, Phone, Email, Department, Education, ExperienceYears, Source, City.");
      setRows(parsed);
      const res = await api.post("/candidates/import/preview", { rows: parsed }) as Rec;
      setPreview(arr(g(res, "rows") || res));
    } catch (e) { notifyErr(e instanceof Error ? e.message : "Could not read that file."); }
  }
  async function commit() {
    setBusy(true);
    try {
      const res = await api.post("/candidates/import", { rows }) as Rec;
      onDone(`Import finished: ${num(res, "created")} created, ${num(res, "skipped")} skipped.`);
    } catch (e) { notifyErr(e instanceof Error ? e.message : "Import failed."); }
    finally { setBusy(false); }
  }
  const valid = preview.filter((r) => r.valid && !r.duplicate).length;
  return (
    <Modal title="Import candidates (CSV)" onClose={onClose} wide>
      <p className="muted">Columns: <strong>Name, Phone, Email, Department, Education, ExperienceYears, Source, City</strong>. Preview checks duplicates and invalid rows before importing.</p>
      <div className="toolbar-row">
        <label className="btn ghost small" style={{ cursor: "pointer" }}>
          Choose CSV file
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />
        </label>
        <button className="btn ghost small" onClick={() => downloadCsv([{ Name: "Arun Kumar", Phone: "9876543210", Email: "arun@example.in", Department: "Spinning", Education: "Diploma — Textile", ExperienceYears: 3, Source: "Walk-in", City: "Virudhunagar" }], "candidate-import-template.csv")}>Download template</button>
      </div>
      {preview.length > 0 && (
        <>
          <p style={{ marginTop: "1rem" }}><strong>{valid}</strong> of {preview.length} rows ready to import. {preview.length - valid} will be skipped (invalid or duplicate).</p>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}><table>
            <thead><tr><th>Row</th><th>Name</th><th>Phone</th><th>Department</th><th>Status</th></tr></thead>
            <tbody>
              {preview.map((r, i) => (
                <tr key={i}><td>{num(r, "row") || i + 1}</td><td>{str(r, "name")}</td><td>{str(r, "phone")}</td><td>{str(r, "department")}</td>
                  <td>{r.duplicate ? <Badge value="duplicate" /> : r.valid ? <Badge value="active" /> : <span className="err">{arr(g(r, "errors")).join("; ") || "Invalid"}</span>}</td></tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}
      <div className="form-actions" style={{ marginTop: "1rem" }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={!valid || busy} onClick={() => void commit()}>{busy ? "Importing…" : `Import ${valid} candidates`}</button>
      </div>
    </Modal>
  );
}

/* ================= Pipeline ================= */
export function AdminPipeline() {
  const { toast, ok, err } = useToast();
  const [deptId, setDeptId] = useState("");
  const [view, setView] = useState<"board" | "list">("board");
  const { list: departments } = useList("/departments");
  const { list: summary } = useList("/applications/pipeline/summary");
  const { list: apps, loading, error, load } = useList(`/applications?pageSize=200${deptId ? `&departmentId=${deptId}` : ""}`);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    summary.forEach((s) => m.set(str(s, "stage"), num(s, "count")));
    if (!summary.length) apps.forEach((a) => m.set(cStage(a), (m.get(cStage(a)) || 0) + 1));
    return m;
  }, [summary, apps]);
  async function move(app: Rec, stage: string) {
    try {
      await api.patch(`/applications/${idOf(app)}/stage`, { stage });
      ok(`${cName(app)} moved to ${stageLabel(stage)}.`);
      void load();
    } catch (e) { err(e instanceof Error ? e.message : "Stage change failed."); }
  }
  return (
    <AdminShell title="Hiring Pipeline" sub="All 14 stages, from application to joining. Move candidates as they progress."
      actions={<>
        <div className="lang-toggle" role="group" aria-label="View">
          <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
          <button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button>
        </div>
      </>}>
      {toast}
      <div className="filter-bar">
        <Field label="Department"><select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">All departments</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
        <span className="muted">{apps.length} applications</span>
      </div>
      {loading ? <Loading label="Loading pipeline…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : apps.length === 0 ? <Empty title="No applications yet" text="Applications will appear here as candidates apply." />
        : view === "board" ? (
          <div className="board">
            {STAGES.map((stage) => {
              const col = apps.filter((a) => cStage(a) === stage);
              return (
                <section className="board-col" key={stage} aria-label={stageLabel(stage)}>
                  <h3>{stageLabel(stage)}<span>{counts.get(stage) ?? col.length}</span></h3>
                  {col.length === 0 ? <p className="muted small">No candidates</p> : col.slice(0, 30).map((a) => (
                    <article className="board-card" key={idOf(a)}>
                      <strong>{cName(a) || cName((g(a, "candidate") || {}) as Rec)}</strong>
                      <small>{str(a, "vacancyTitle", "vacancy_title", "role", "job_role_name")} · {str(a, "departmentName", "department_name", "department")}</small>
                      <div className="toolbar-row" style={{ marginBottom: ".5rem" }}><Score value={g(a, "score") === undefined ? null : num(a, "score")} /><span className="muted small">{fmtDate(g(a, "appliedAt", "applied_at", "createdAt", "created_at"))}</span></div>
                      <select aria-label={`Move ${cName(a)} to stage`} value={stage} onChange={(e) => void move(a, e.target.value)}>
                        {STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
                      </select>
                    </article>
                  ))}
                  {col.length > 30 && <p className="muted small">+ {col.length - 30} more — use List view or filters.</p>}
                </section>
              );
            })}
          </div>
        ) : (
          <section className="panel no-pad"><div className="table-wrap"><table>
            <thead><tr><th>Candidate</th><th>Role</th><th>Department</th><th>Score</th><th>Applied</th><th>Stage</th><th>Move to</th></tr></thead>
            <tbody>
              {apps.map((a) => (
                <tr key={idOf(a)}>
                  <td><strong>{cName(a)}</strong></td>
                  <td>{str(a, "vacancyTitle", "vacancy_title", "role", "job_role_name")}</td>
                  <td>{str(a, "departmentName", "department_name", "department")}</td>
                  <td><Score value={g(a, "score") === undefined ? null : num(a, "score")} /></td>
                  <td>{fmtDate(g(a, "appliedAt", "applied_at", "createdAt", "created_at"))}</td>
                  <td><Badge value={cStage(a)} /></td>
                  <td><select className="input" aria-label="Move to stage" value={cStage(a)} onChange={(e) => void move(a, e.target.value)}>{STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></td>
                </tr>
              ))}
            </tbody>
          </table></div></section>
        )}
    </AdminShell>
  );
}
