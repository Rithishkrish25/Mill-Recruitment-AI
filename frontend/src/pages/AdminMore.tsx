import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "../services/api";
import { API_BASE, TTS_URL } from "../services/config";
import { useAuth } from "../context/AuthContext";
import { resetDemo } from "../services/demo";
import { exportRows, useFetch, useList } from "../components/adminShared";
import { AdminShell, Badge, Bar, Empty, ErrorBox, Field, Loading, Modal, Score, useToast } from "../components/ui";
import { arr, downloadCsv, fmtDate, fmtDateTime, g, idOf, num, parseCsv, pretty, roleLabel, salaryText, stageLabel, str } from "../lib/core";
import type { Rec } from "../lib/core";

/* ================= Vacancies ================= */
export function AdminVacancies() {
  const { toast, ok, err } = useToast();
  const [editing, setEditing] = useState<Rec | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Rec | null>(null);
  const { list: vacancies, loading, error, load } = useList("/vacancies");
  const { list: departments } = useList("/departments");
  const { list: progress } = useList("/vacancies/progress/departments");
  async function setStatus(v: Rec, status: string) {
    try { await api.patch(`/vacancies/${idOf(v)}/status`, { status }); ok(`"${str(v, "title")}" is now ${pretty(status)}.`); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Status change failed."); }
  }
  return (
    <AdminShell title="Vacancies" sub="Create, publish and close roles. Track applications and department progress."
      actions={<button className="btn small" onClick={() => setCreating(true)}>+ New vacancy</button>}>
      {toast}
      {loading ? <Loading label="Loading vacancies…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
        <>
          <section className="panel no-pad" style={{ marginBottom: "1.4rem" }}>
            <div className="table-wrap"><table>
              <thead><tr><th>Role</th><th>Department</th><th>Openings</th><th>Applications</th><th>Filled</th><th>Salary</th><th>Closing</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {vacancies.map((v) => (
                  <tr key={idOf(v)}>
                    <td><strong>{str(v, "title", "name")}</strong><span className="cell-sub">{str(v, "shift")} · {num(v, "experienceMin", "experience_min")}–{num(v, "experienceMax", "experience_max")} yrs</span></td>
                    <td>{str(v, "departmentName", "department_name", "department")}</td>
                    <td>{num(v, "openings")}</td>
                    <td>{num(v, "applicationsCount", "application_count", "applications_count", "applications")}</td>
                    <td>{num(v, "filled", "joined_count", "joinedCount")}</td>
                    <td>{salaryText(v)}</td>
                    <td>{fmtDate(g(v, "closingDate", "closing_date"))}</td>
                    <td><Badge value={str(v, "status")} /></td>
                    <td><div className="toolbar-row">
                      <button className="btn ghost small" onClick={() => setViewing(v)}>Applications</button>
                      <button className="btn ghost small" onClick={() => setEditing(v)}>Edit</button>
                      {str(v, "status") !== "published" && <button className="btn small" onClick={() => void setStatus(v, "published")}>Publish</button>}
                      {str(v, "status") === "published" && <button className="btn ghost small" onClick={() => void setStatus(v, "closed")}>Close</button>}
                      {str(v, "status") !== "on_hold" && <button className="btn ghost small" onClick={() => void setStatus(v, "on_hold")}>Hold</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
          <section className="panel">
            <h3>Department hiring progress</h3>
            <div className="pipe-list">
              {progress.filter((p) => num(p, "openings") || num(p, "applications")).map((p, i, all) => (
                <div className="pipe-row" key={idOf(p) || i}>
                  <span>{str(p, "departmentName", "department_name", "department")}</span>
                  <Bar value={num(p, "applications")} max={Math.max(1, ...all.map((x) => num(x, "applications")))} />
                  <b>{num(p, "applications")} apps</b>
                  <span className="muted small">{num(p, "openings")} openings · {num(p, "joined")} joined</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
      {(creating || editing) && (
        <VacancyModal vacancy={editing} departments={departments}
          onClose={() => { setCreating(false); setEditing(null); }}
          onDone={() => { setCreating(false); setEditing(null); ok(editing ? "Vacancy updated." : "Vacancy created as draft — publish when ready."); void load(); }}
          notifyErr={err} />
      )}
      {viewing && <VacancyApplications vacancy={viewing} onClose={() => setViewing(null)} />}
    </AdminShell>
  );
}

function VacancyModal({ vacancy, departments, onClose, onDone, notifyErr }: { vacancy: Rec | null; departments: Rec[]; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    title: str(vacancy, "title"), departmentId: str(vacancy, "departmentId", "department_id"),
    location: str(vacancy, "location") || "Textile cluster, Tamil Nadu",
    shift: str(vacancy, "shift") || "Rotational shift", employmentType: str(vacancy, "employmentType") || "Full-time",
    openings: String(num(vacancy, "openings") || 1),
    experienceMin: String(num(vacancy, "experienceMin")), experienceMax: String(num(vacancy, "experienceMax") || 5),
    salaryMin: String(num(vacancy, "salaryMin") || ""), salaryMax: String(num(vacancy, "salaryMax") || ""),
    closingDate: str(vacancy, "closingDate").slice(0, 10),
    description: str(vacancy, "description"), responsibilities: str(vacancy, "responsibilities"),
    requirements: str(vacancy, "requirements"), skills: arr(g(vacancy, "skills")).join(", "),
    status: str(vacancy, "status") || "draft",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.title.trim().length < 3) return notifyErr("Enter a role title.");
    if (!form.departmentId) return notifyErr("Select a department.");
    if (Number(form.openings) < 1) return notifyErr("Openings must be at least 1.");
    setBusy(true);
    const payload = {
      ...form, openings: Number(form.openings), experienceMin: Number(form.experienceMin) || 0,
      experienceMax: Number(form.experienceMax) || 0,
      salaryMin: form.salaryMin ? Number(form.salaryMin) : null,
      salaryMax: form.salaryMax ? Number(form.salaryMax) : null,
      skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
    };
    try {
      if (vacancy) await api.put(`/vacancies/${idOf(vacancy)}`, payload);
      else await api.post("/vacancies", payload);
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={vacancy ? "Edit vacancy" : "New vacancy"} onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        <div className="form-2">
          <Field label="Role title *"><input required value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Spinning Operator" /></Field>
          <Field label="Department *"><select required value={form.departmentId} onChange={(e) => set("departmentId", e.target.value)}><option value="">Select…</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
          <Field label="Location"><input value={form.location} onChange={(e) => set("location", e.target.value)} /></Field>
          <Field label="Shift"><select value={form.shift} onChange={(e) => set("shift", e.target.value)}><option>Rotational shift</option><option>General shift</option><option>Night shift</option></select></Field>
          <Field label="Openings *"><input type="number" min={1} value={form.openings} onChange={(e) => set("openings", e.target.value)} /></Field>
          <Field label="Closing date"><input type="date" value={form.closingDate} onChange={(e) => set("closingDate", e.target.value)} /></Field>
          <Field label="Experience min (yrs)"><input type="number" min={0} value={form.experienceMin} onChange={(e) => set("experienceMin", e.target.value)} /></Field>
          <Field label="Experience max (yrs)"><input type="number" min={0} value={form.experienceMax} onChange={(e) => set("experienceMax", e.target.value)} /></Field>
          <Field label="Salary min (₹/month)"><input type="number" min={0} value={form.salaryMin} onChange={(e) => set("salaryMin", e.target.value)} /></Field>
          <Field label="Salary max (₹/month)"><input type="number" min={0} value={form.salaryMax} onChange={(e) => set("salaryMax", e.target.value)} /></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => set("status", e.target.value)}><option value="draft">Draft</option><option value="published">Published</option><option value="on_hold">On hold</option><option value="closed">Closed</option></select></Field>
          <Field label="Skills" hint="Comma separated"><input value={form.skills} onChange={(e) => set("skills", e.target.value)} /></Field>
        </div>
        <Field label="Description"><textarea rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <Field label="Responsibilities"><textarea rows={2} value={form.responsibilities} onChange={(e) => set("responsibilities", e.target.value)} /></Field>
        <Field label="Requirements"><textarea rows={2} value={form.requirements} onChange={(e) => set("requirements", e.target.value)} /></Field>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : vacancy ? "Save changes" : "Create vacancy"}</button></div>
      </form>
    </Modal>
  );
}

function VacancyApplications({ vacancy, onClose }: { vacancy: Rec; onClose: () => void }) {
  const { list, loading, error } = useList(`/vacancies/${idOf(vacancy)}/applications`);
  return (
    <Modal title={`Applications — ${str(vacancy, "title")}`} onClose={onClose} wide>
      {loading ? <Loading /> : error ? <ErrorBox message={error} /> : list.length === 0
        ? <Empty title="No applications yet" text="Share the job page to start receiving applications." />
        : (
          <div className="table-wrap"><table>
            <thead><tr><th>Candidate</th><th>Score</th><th>Stage</th><th>Applied</th></tr></thead>
            <tbody>{list.map((a) => (
              <tr key={idOf(a)}><td><strong>{str(a, "candidateName") || str((g(a, "candidate") || {}) as Rec, "fullName", "name")}</strong></td>
                <td><Score value={g(a, "score") === undefined ? null : num(a, "score")} /></td>
                <td><Badge value={str(a, "stage", "status")} /></td>
                <td>{fmtDate(g(a, "appliedAt", "createdAt"))}</td></tr>
            ))}</tbody>
          </table></div>
        )}
    </Modal>
  );
}

/* ================= Departments & job roles ================= */
export function AdminDepartments() {
  const { toast, ok, err } = useToast();
  const [editing, setEditing] = useState<Rec | null>(null);
  const [creating, setCreating] = useState(false);
  const [roleForm, setRoleForm] = useState({ title: "", departmentId: "" });
  const { list: departments, loading, error, load } = useList("/departments");
  const { list: roles, load: loadRoles } = useList("/job-roles");
  async function toggle(d: Rec) {
    const next = str(d, "status") === "active" ? "inactive" : "active";
    try { await api.patch(`/departments/${idOf(d)}`, { status: next }); ok(`${str(d, "name")} is now ${next}.`); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  async function addRole(e: FormEvent) {
    e.preventDefault();
    if (roleForm.title.trim().length < 3 || !roleForm.departmentId) return err("Enter a job role title and department.");
    try {
      await api.post("/job-roles", roleForm);
      ok("Job role added."); setRoleForm({ title: "", departmentId: "" }); void loadRoles();
    } catch (ex) { err(ex instanceof Error ? ex.message : "Could not add job role."); }
  }
  return (
    <AdminShell title="Departments" sub="Mill departments, managers, headcount targets and job roles."
      actions={<button className="btn small" onClick={() => setCreating(true)}>+ New department</button>}>
      {toast}
      {loading ? <Loading label="Loading departments…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
        <>
          <div className="dept-grid" style={{ marginBottom: "1.4rem" }}>
            {departments.map((d) => (
              <article className="dept-card" key={idOf(d)}>
                <div className="toolbar-row"><h3 style={{ margin: 0 }}>{str(d, "name")}</h3><span className="spacer" /><Badge value={str(d, "status") || "active"} /></div>
                <p style={{ margin: ".5rem 0" }}>Manager: <strong>{str(d, "managerName", "manager") || "—"}</strong><br />
                  Code: {str(d, "code") || "—"} · Headcount target: {num(d, "headcountTarget", "headcount_target") || "—"}<br />
                  Job roles: {roles.filter((r) => str(r, "departmentId", "department_id") === idOf(d)).length}</p>
                <div className="toolbar-row">
                  <button className="btn ghost small" onClick={() => setEditing(d)}>Edit</button>
                  <button className="btn ghost small" onClick={() => void toggle(d)}>{str(d, "status") === "active" ? "Disable" : "Enable"}</button>
                </div>
              </article>
            ))}
          </div>
          <section className="panel">
            <h3>Job roles</h3>
            <form className="filter-bar" onSubmit={addRole}>
              <div className="field grow"><span>New job role</span><input className="input" value={roleForm.title} onChange={(e) => setRoleForm({ ...roleForm, title: e.target.value })} placeholder="e.g. Ring Frame Doffer" /></div>
              <Field label="Department"><select value={roleForm.departmentId} onChange={(e) => setRoleForm({ ...roleForm, departmentId: e.target.value })}><option value="">Select…</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
              <button className="btn small">Add role</button>
            </form>
            <div className="dept-chips">
              {roles.map((r) => <span key={idOf(r)}>{str(r, "title", "name")} <small className="muted">· {str(r, "departmentName", "department_name", "department")}</small></span>)}
            </div>
          </section>
        </>
      )}
      {(creating || editing) && (
        <DepartmentModal department={editing} onClose={() => { setCreating(false); setEditing(null); }}
          onDone={() => { setCreating(false); setEditing(null); ok(editing ? "Department updated." : "Department created."); void load(); }} notifyErr={err} />
      )}
    </AdminShell>
  );
}

function DepartmentModal({ department, onClose, onDone, notifyErr }: { department: Rec | null; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    name: str(department, "name"), code: str(department, "code"),
    managerName: str(department, "managerName", "manager"),
    headcountTarget: String(num(department, "headcountTarget") || ""),
    description: str(department, "description"), status: str(department, "status") || "active",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.name.trim().length < 2) return notifyErr("Enter a department name.");
    setBusy(true);
    const payload = { ...form, manager: form.managerName, headcountTarget: form.headcountTarget ? Number(form.headcountTarget) : 0 };
    try {
      if (department) await api.put(`/departments/${idOf(department)}`, payload);
      else await api.post("/departments", payload);
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={department ? "Edit department" : "New department"} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="form-2">
          <Field label="Department name *"><input required value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Code"><input value={form.code} onChange={(e) => set("code", e.target.value)} placeholder="e.g. SPN" /></Field>
          <Field label="Manager"><input value={form.managerName} onChange={(e) => set("managerName", e.target.value)} /></Field>
          <Field label="Headcount target"><input type="number" min={0} value={form.headcountTarget} onChange={(e) => set("headcountTarget", e.target.value)} /></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => set("status", e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
        </div>
        <Field label="Description"><textarea rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save department"}</button></div>
      </form>
    </Modal>
  );
}

/* ================= Interviews ================= */
export function AdminInterviews() {
  const { toast, ok, err } = useToast();
  const [status, setStatus] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [editing, setEditing] = useState<Rec | null>(null);
  const [reviewing, setReviewing] = useState<Rec | null>(null);
  const { list: interviews, loading, error, load } = useList(`/interviews${status ? `?status=${status}` : ""}`);
  async function setInterviewStatus(i: Rec, next: string) {
    try { await api.patch(`/interviews/${idOf(i)}/status`, { status: next }); ok(`Interview ${next}.`); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  return (
    <AdminShell title="Interviews" sub="Schedule, assign, reschedule and review candidate interviews."
      actions={<button className="btn small" onClick={() => setScheduling(true)}>+ Schedule interview</button>}>
      {toast}
      <div className="filter-bar">
        <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{["scheduled", "completed", "cancelled", "rescheduled", "no_show"].map((s) => <option key={s} value={s}>{pretty(s)}</option>)}</select></Field>
        <span className="muted">{interviews.length} interviews</span>
      </div>
      {loading ? <Loading label="Loading interviews…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : interviews.length === 0 ? <Empty title="No interviews found" text="Schedule an interview for a shortlisted candidate." action={<button className="btn" onClick={() => setScheduling(true)}>Schedule interview</button>} />
        : (
          <section className="panel no-pad"><div className="table-wrap"><table>
            <thead><tr><th>Candidate</th><th>Role / Department</th><th>When</th><th>Mode</th><th>Interviewer</th><th>Round</th><th>Score</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {interviews.map((i) => (
                <tr key={idOf(i)}>
                  <td><strong>{str(i, "candidateName", "candidate_name")}</strong></td>
                  <td>{str(i, "vacancyTitle", "vacancy_title", "role")}<span className="cell-sub">{str(i, "departmentName", "department_name", "department")}</span></td>
                  <td>{fmtDateTime(g(i, "scheduledAt", "scheduled_at"))}</td>
                  <td>{str(i, "mode")}<span className="cell-sub">{str(i, "location")}</span></td>
                  <td>{str(i, "interviewerName", "interviewer")}</td>
                  <td>{num(i, "round") || 1}</td>
                  <td><Score value={g(i, "score") === undefined || g(i, "score") === null ? null : num(i, "score")} /></td>
                  <td><Badge value={str(i, "status")} /></td>
                  <td><div className="toolbar-row">
                    <button className="btn ghost small" onClick={() => setReviewing(i)}>Answers</button>
                    <button className="btn ghost small" onClick={() => setEditing(i)}>Reschedule</button>
                    {str(i, "status") === "scheduled" && <button className="btn ghost small" onClick={() => void setInterviewStatus(i, "completed")}>Complete</button>}
                    {str(i, "status") !== "cancelled" && <button className="btn ghost small" onClick={() => void setInterviewStatus(i, "cancelled")}>Cancel</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table></div></section>
        )}
      {(scheduling || editing) && (
        <InterviewModal interview={editing} onClose={() => { setScheduling(false); setEditing(null); }}
          onDone={() => { setScheduling(false); setEditing(null); ok(editing ? "Interview updated." : "Interview scheduled."); void load(); }} notifyErr={err} />
      )}
      {reviewing && <InterviewReview interview={reviewing} onClose={() => setReviewing(null)} />}
    </AdminShell>
  );
}

function InterviewModal({ interview, onClose, onDone, notifyErr }: { interview: Rec | null; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const { list: candidates } = useList("/candidates?pageSize=100&sort=newest");
  const [form, setForm] = useState({
    candidateId: str(interview, "candidateId", "candidate_id"),
    interviewerName: str(interview, "interviewerName", "interviewer"),
    scheduledAt: str(interview, "scheduledAt", "scheduled_at").slice(0, 16),
    mode: str(interview, "mode") || "In person", location: str(interview, "location") || "HR office, Main gate",
    round: String(num(interview, "round") || 1), notes: str(interview, "notes"),
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!interview && !form.candidateId) return notifyErr("Select a candidate.");
    if (!form.scheduledAt) return notifyErr("Pick a date and time.");
    if (!form.interviewerName.trim()) return notifyErr("Assign an interviewer.");
    setBusy(true);
    const payload = { ...form, round: Number(form.round), scheduledAt: new Date(form.scheduledAt).toISOString(), status: interview ? "rescheduled" : "scheduled" };
    try {
      if (interview) await api.patch(`/interviews/${idOf(interview)}`, payload);
      else await api.post("/interviews", payload);
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={interview ? "Reschedule / reassign interview" : "Schedule interview"} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {!interview && (
          <Field label="Candidate *">
            <select required value={form.candidateId} onChange={(e) => set("candidateId", e.target.value)}>
              <option value="">Select candidate…</option>
              {candidates.map((c) => <option key={idOf(c)} value={idOf(c)}>{str(c, "fullName", "name")} — {str(c, "appliedRole", "vacancyTitle")} ({stageLabel(str(c, "stage", "status"))})</option>)}
            </select>
          </Field>
        )}
        <div className="form-2">
          <Field label="Date & time *"><input type="datetime-local" required value={form.scheduledAt} onChange={(e) => set("scheduledAt", e.target.value)} /></Field>
          <Field label="Interviewer *"><input required value={form.interviewerName} onChange={(e) => set("interviewerName", e.target.value)} placeholder="e.g. S. Revathi" /></Field>
          <Field label="Mode"><select value={form.mode} onChange={(e) => set("mode", e.target.value)}><option>In person</option><option>Phone</option><option>Video</option></select></Field>
          <Field label="Round"><select value={form.round} onChange={(e) => set("round", e.target.value)}><option value="1">Round 1</option><option value="2">Round 2</option><option value="3">HR round</option></select></Field>
        </div>
        <Field label="Location / meeting link"><input value={form.location} onChange={(e) => set("location", e.target.value)} /></Field>
        <Field label="Notes"><textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : interview ? "Save changes" : "Schedule"}</button></div>
      </form>
    </Modal>
  );
}

function InterviewReview({ interview, onClose }: { interview: Rec; onClose: () => void }) {
  const { data: answers, loading } = useFetch<unknown>(`/interviews/${idOf(interview)}/answers`);
  const { data: evaluation } = useFetch<Rec>(`/interviews/${idOf(interview)}/evaluation`);
  const rows = arr(answers);
  return (
    <Modal title={`Interview review — ${str(interview, "candidateName")}`} onClose={onClose} wide>
      <p className="muted">{str(interview, "vacancyTitle")} · {fmtDateTime(g(interview, "scheduledAt"))} · {str(interview, "interviewerName")}</p>
      {evaluation && (
        <div className="score-panel" style={{ marginBottom: "1.2rem" }}>
          <Score value={g(evaluation, "score") === null || g(evaluation, "score") === undefined ? null : num(evaluation, "score")} />
          <div>
            <strong>{str(evaluation, "recommendation") || "HR review pending"}</strong>
            <p className="muted" style={{ margin: ".3rem 0 0" }}>{str(evaluation, "summary")}</p>
            <p className="muted small" style={{ margin: ".3rem 0 0" }}>{str(evaluation, "note") || "AI recommendation only — HR makes the final decision."}</p>
          </div>
        </div>
      )}
      <h3>Answers</h3>
      {loading ? <Loading /> : rows.length === 0 ? <Empty title="No recorded answers" text="Round 1 / Round 2 answers will appear here after the candidate completes them." />
        : rows.map((a, i) => (
          <div className="q-row" key={idOf(a) || i}>
            <div>
              <strong>{str(a, "question", "questionText", "questionId") || `Answer ${i + 1}`}</strong>
              <p>{str(a, "answerText", "answer", "normalizedValue") || "—"}</p>
              <small>{str(a, "answerMode", "mode")} {g(a, "score") !== undefined ? `· score ${num(a, "score")}` : ""} {str(a, "note")}</small>
            </div>
          </div>
        ))}
      {str(interview, "notes") && <><h3 className="panel-sub">Interviewer notes</h3><p>{str(interview, "notes")}</p></>}
    </Modal>
  );
}

/* ================= Questions ================= */
export function AdminQuestions() {
  const { toast, ok, err } = useToast();
  const [search, setSearch] = useState("");
  const [deptId, setDeptId] = useState("");
  const [category, setCategory] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [type, setType] = useState("");
  const [editing, setEditing] = useState<Rec | null>(null);
  const [creating, setCreating] = useState(false);
  const { list: departments } = useList("/departments");
  const qs = new URLSearchParams();
  if (search) qs.set("search", search); if (deptId) qs.set("departmentId", deptId);
  if (category) qs.set("category", category); if (difficulty) qs.set("difficulty", difficulty); if (type) qs.set("type", type);
  const { list: questions, loading, error, load } = useList(`/questions${qs.toString() ? `?${qs}` : ""}`);
  async function toggle(q: Rec) {
    const next = str(q, "status") === "active" ? "inactive" : "active";
    try { await api.patch(`/questions/${idOf(q)}/status`, { status: next }); ok(`Question ${next}.`); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  async function doExport() {
    try {
      ok(await exportRows({
        apiPath: "/questions/export?format=csv", filenameBase: "question-bank", format: "csv",
        demoRows: async () => arr(await api.get("/questions/export")),
      }));
    } catch (e) { err(e instanceof Error ? e.message : "Export failed."); }
  }
  async function importFile(file: File) {
    try {
      const rows = parseCsv(await file.text());
      if (!rows.length) return err("No rows found. Columns: Question, Tamil, Department, Category, Difficulty, Type, Round.");
      const res = await api.post("/questions/import", { rows }) as Rec;
      ok(`Imported ${num(res, "created")} questions.`);
      void load();
    } catch (e) { err(e instanceof Error ? e.message : "Import failed."); }
  }
  return (
    <AdminShell title="Question Bank" sub="Round 1 and Round 2 questions by department, category, difficulty and type."
      actions={<>
        <button className="btn ghost small" onClick={() => void doExport()}>Export CSV</button>
        <label className="btn ghost small" style={{ cursor: "pointer" }}>Import CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }} />
        </label>
        <button className="btn small" onClick={() => setCreating(true)}>+ New question</button>
      </>}>
      {toast}
      <div className="filter-bar">
        <div className="field grow"><span>Search</span><input className="input" type="search" placeholder="Search question text…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Field label="Department"><select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">All</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
        <Field label="Category"><select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{["introduction", "technical", "safety", "behavioural", "availability"].map((c) => <option key={c} value={c}>{pretty(c)}</option>)}</select></Field>
        <Field label="Difficulty"><select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}><option value="">All</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></Field>
        <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="voice">Voice</option><option value="text">Text</option><option value="mcq">MCQ</option><option value="yes_no">Yes / No</option></select></Field>
      </div>
      {loading ? <Loading label="Loading questions…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : questions.length === 0 ? <Empty title="No questions match" action={<button className="btn" onClick={() => setCreating(true)}>Add a question</button>} />
        : (
          <section className="panel">
            {questions.map((q) => (
              <div className="q-row" key={idOf(q)}>
                <div>
                  <strong>{str(q, "text", "questionText", "question_text")}</strong>
                  <p>{str(q, "textTamil", "question_text_tamil")}</p>
                  <small>{str(q, "departmentName", "department_name", "department") || "General"} · {pretty(str(q, "category"))} · {pretty(str(q, "difficulty"))} · {pretty(str(q, "type"))} · Round {num(q, "round") || 2}</small>
                  {arr(g(q, "options")).length > 0 && <p className="muted small">Options: {arr(g(q, "options")).map(String).join(" · ")}</p>}
                </div>
                <Badge value={str(q, "status") || "active"} />
                <button className="btn ghost small" onClick={() => setEditing(q)}>Edit</button>
                <button className="btn ghost small" onClick={() => void toggle(q)}>{str(q, "status") === "active" ? "Disable" : "Enable"}</button>
              </div>
            ))}
          </section>
        )}
      {(creating || editing) && (
        <QuestionModal question={editing} departments={departments} onClose={() => { setCreating(false); setEditing(null); }}
          onDone={() => { setCreating(false); setEditing(null); ok(editing ? "Question updated." : "Question added."); void load(); }} notifyErr={err} />
      )}
    </AdminShell>
  );
}

function QuestionModal({ question, departments, onClose, onDone, notifyErr }: { question: Rec | null; departments: Rec[]; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    text: str(question, "text", "questionText"), textTamil: str(question, "textTamil", "question_text_tamil"),
    departmentId: str(question, "departmentId", "department_id"), category: str(question, "category") || "technical",
    difficulty: str(question, "difficulty") || "medium", type: str(question, "type") || "voice",
    round: String(num(question, "round") || 2),
    options: arr(g(question, "options")).map(String).join("\n"),
    correctOption: String(g(question, "correctOption") ?? 0),
    expectedAnswer: str(question, "expectedAnswer"),
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.text.trim().length < 8) return notifyErr("Enter the full question text.");
    const options = form.options.split("\n").map((s) => s.trim()).filter(Boolean);
    if (form.type === "mcq" && options.length < 2) return notifyErr("MCQ needs at least 2 options (one per line).");
    setBusy(true);
    const payload = { ...form, round: Number(form.round), options, correctOption: form.type === "mcq" ? Number(form.correctOption) : null };
    try {
      if (question) await api.put(`/questions/${idOf(question)}`, payload);
      else await api.post("/questions", payload);
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={question ? "Edit question" : "New question"} onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Question (English) *"><textarea rows={2} required value={form.text} onChange={(e) => set("text", e.target.value)} /></Field>
        <Field label="Question (Tamil)"><textarea rows={2} value={form.textTamil} onChange={(e) => set("textTamil", e.target.value)} placeholder="தமிழில் கேள்வி" /></Field>
        <div className="form-2">
          <Field label="Department"><select value={form.departmentId} onChange={(e) => set("departmentId", e.target.value)}><option value="">General</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
          <Field label="Category"><select value={form.category} onChange={(e) => set("category", e.target.value)}>{["introduction", "technical", "safety", "behavioural", "availability"].map((c) => <option key={c} value={c}>{pretty(c)}</option>)}</select></Field>
          <Field label="Difficulty"><select value={form.difficulty} onChange={(e) => set("difficulty", e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></Field>
          <Field label="Type"><select value={form.type} onChange={(e) => set("type", e.target.value)}><option value="voice">Voice</option><option value="text">Text</option><option value="mcq">MCQ</option><option value="yes_no">Yes / No</option></select></Field>
          <Field label="Round"><select value={form.round} onChange={(e) => set("round", e.target.value)}><option value="1">Round 1</option><option value="2">Round 2</option></select></Field>
          {form.type === "mcq" && <Field label="Correct option number (0 = first)"><input type="number" min={0} value={form.correctOption} onChange={(e) => set("correctOption", e.target.value)} /></Field>}
        </div>
        {form.type === "mcq" && <Field label="Options (one per line)"><textarea rows={4} value={form.options} onChange={(e) => set("options", e.target.value)} /></Field>}
        <Field label="Expected answer / scoring guide"><textarea rows={2} value={form.expectedAnswer} onChange={(e) => set("expectedAnswer", e.target.value)} /></Field>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save question"}</button></div>
      </form>
    </Modal>
  );
}

/* ================= Reports ================= */
const REPORT_TYPES: [string, string][] = [
  ["candidates", "Candidates"], ["applications", "Applications / Pipeline"], ["vacancies", "Vacancies"],
  ["departments", "Department progress"], ["interviews", "Interviews"], ["onboarding", "Onboarding / Joining"], ["sources", "Candidate sources"],
];
export function AdminReports() {
  const { toast, ok, err } = useToast();
  const [type, setType] = useState("candidates");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [deptId, setDeptId] = useState("");
  const { list: departments } = useList("/departments");
  const qs = new URLSearchParams({ format: "json" });
  if (from) qs.set("from", from); if (to) qs.set("to", to); if (deptId) qs.set("departmentId", deptId);
  const { data, loading, error, load } = useFetch<unknown>(`/reports/${type}?${qs}`);
  const rows = arr(data);
  const cols = rows.length ? Object.keys(rows[0]) : [];
  async function download(format: "csv" | "xlsx") {
    try {
      const q2 = new URLSearchParams({ format });
      if (from) q2.set("from", from); if (to) q2.set("to", to); if (deptId) q2.set("departmentId", deptId);
      ok(await exportRows({
        apiPath: `/reports/${type}?${q2}`, filenameBase: `report-${type}`, format,
        demoRows: () => rows,
      }));
    } catch (e) { err(e instanceof Error ? e.message : "Download failed."); }
  }
  return (
    <AdminShell title="Reports" sub="Filter, preview, download CSV/Excel, or print a clean report."
      actions={<>
        <button className="btn ghost small" onClick={() => void download("csv")}>Download CSV</button>
        <button className="btn ghost small" onClick={() => void download("xlsx")}>Download Excel</button>
        <button className="btn small" onClick={() => window.print()}>Print report</button>
      </>}>
      {toast}
      <div className="filter-bar no-print">
        <Field label="Report type"><select value={type} onChange={(e) => setType(e.target.value)}>{REPORT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Department"><select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">All departments</option>{departments.map((d) => <option key={idOf(d)} value={idOf(d)}>{str(d, "name")}</option>)}</select></Field>
      </div>
      <div className="print-only"><h1>Mill Recruitment AI — {REPORT_TYPES.find(([v]) => v === type)?.[1]} report</h1><p>Generated {new Date().toLocaleString("en-IN")}</p></div>
      {loading ? <Loading label="Building report…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : rows.length === 0 ? <Empty title="No rows in this report" text="Widen the date range or clear the department filter." />
        : (
          <section className="panel no-pad">
            <p className="muted small" style={{ padding: "1rem 1rem 0" }}>{rows.length} rows</p>
            <div className="table-wrap" style={{ maxHeight: "70vh", overflowY: "auto" }}><table>
              <thead><tr>{cols.map((c) => <th key={c}>{pretty(c)}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 200).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{String(r[c] ?? "—")}</td>)}</tr>)}</tbody>
            </table></div>
            {rows.length > 200 && <p className="muted small" style={{ padding: "0 1rem 1rem" }}>Preview shows first 200 rows — download for the full report.</p>}
          </section>
        )}
    </AdminShell>
  );
}

/* ================= Onboarding ================= */
export function AdminOnboarding() {
  const { toast, ok, err } = useToast();
  const [editing, setEditing] = useState<Rec | null>(null);
  const { list, loading, error, load } = useList("/onboarding");
  async function toggleCheck(o: Rec, idx: number) {
    const checklist = arr(g(o, "checklist")).map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
    try { await api.put(`/onboarding/${idOf(o)}`, { checklist }); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  return (
    <AdminShell title="Onboarding" sub="Offers, joining dates and first-week checklists for selected candidates.">
      {toast}
      {loading ? <Loading label="Loading onboarding…" /> : error ? <ErrorBox message={error} onRetry={load} />
        : list.length === 0 ? <Empty title="No candidates in onboarding yet" text="Selected candidates appear here when they reach the offer stage." />
        : (
          <div className="admin-grid">
            {list.map((o) => {
              const checklist = arr(g(o, "checklist"));
              const done = checklist.filter((c) => c.done).length;
              return (
                <article className="panel" key={idOf(o)}>
                  <div className="toolbar-row"><h3 style={{ margin: 0 }}>{str(o, "candidateName")}</h3><span className="spacer" /><Badge value={str(o, "status")} /></div>
                  <p className="muted">{str(o, "vacancyTitle", "vacancy_title")} · {str(o, "departmentName", "department_name")}</p>
                  <dl className="kv-grid">
                    <div><dt>Offer</dt><dd>{pretty(str(o, "offerStatus"))} {g(o, "offerDate") ? `· ${fmtDate(g(o, "offerDate"))}` : ""}</dd></div>
                    <div><dt>Joining date</dt><dd>{fmtDate(g(o, "joiningDate"))}</dd></div>
                    <div><dt>Buddy / mentor</dt><dd>{str(o, "buddy") || "—"}</dd></div>
                    <div><dt>Induction</dt><dd>{fmtDate(g(o, "inductionAt"))}</dd></div>
                  </dl>
                  <p className="muted small" style={{ margin: ".9rem 0 .3rem" }}>Checklist {done}/{checklist.length}</p>
                  <Bar value={done} max={Math.max(1, checklist.length)} />
                  {checklist.map((c, i) => (
                    <label className="check-row" key={i}>
                      <input type="checkbox" checked={Boolean(c.done)} onChange={() => void toggleCheck(o, i)} />
                      <span style={{ textDecoration: c.done ? "line-through" : "none" }}>{str(c, "label")}</span>
                    </label>
                  ))}
                  <button className="btn ghost small" style={{ marginTop: ".9rem" }} onClick={() => setEditing(o)}>Edit offer / joining</button>
                </article>
              );
            })}
          </div>
        )}
      {editing && (
        <OnboardingModal record={editing} onClose={() => setEditing(null)}
          onDone={() => { setEditing(null); ok("Onboarding updated."); void load(); }} notifyErr={err} />
      )}
    </AdminShell>
  );
}

function OnboardingModal({ record, onClose, onDone, notifyErr }: { record: Rec; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    offerStatus: str(record, "offerStatus") || "pending",
    offerDate: str(record, "offerDate").slice(0, 10),
    joiningDate: str(record, "joiningDate").slice(0, 10),
    status: str(record, "status") || "offer_stage",
    buddy: str(record, "buddy"), inductionAt: str(record, "inductionAt").slice(0, 10),
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      await api.put(`/onboarding/${idOf(record)}`, {
        ...form,
        offerDate: form.offerDate || null, joiningDate: form.joiningDate || null, inductionAt: form.inductionAt || null,
      });
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={`Onboarding — ${str(record, "candidateName")}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="form-2">
          <Field label="Offer status"><select value={form.offerStatus} onChange={(e) => set("offerStatus", e.target.value)}><option value="pending">Pending</option><option value="released">Released</option><option value="accepted">Accepted</option><option value="declined">Declined</option></select></Field>
          <Field label="Offer date"><input type="date" value={form.offerDate} onChange={(e) => set("offerDate", e.target.value)} /></Field>
          <Field label="Joining date"><input type="date" value={form.joiningDate} onChange={(e) => set("joiningDate", e.target.value)} /></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => set("status", e.target.value)}><option value="offer_stage">Offer stage</option><option value="joining_scheduled">Joining scheduled</option><option value="joined">Joined</option><option value="dropped">Dropped</option></select></Field>
          <Field label="Buddy / mentor"><input value={form.buddy} onChange={(e) => set("buddy", e.target.value)} /></Field>
          <Field label="Induction date"><input type="date" value={form.inductionAt} onChange={(e) => set("inductionAt", e.target.value)} /></Field>
        </div>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
      </form>
    </Modal>
  );
}

/* ================= Notifications ================= */
export function AdminNotifications() {
  const { toast, ok, err } = useToast();
  const { list, loading, error, load } = useList("/notifications");
  const unread = list.filter((n) => !(n.read ?? n.isRead)).length;
  async function markRead(n: Rec) {
    try { await api.patch(`/notifications/${idOf(n)}/read`); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  async function markAll() {
    try { await api.post("/notifications/read-all"); ok("All notifications marked read."); void load(); }
    catch (e) { err(e instanceof Error ? e.message : "Update failed."); }
  }
  return (
    <AdminShell title="Notifications" sub={`${unread} unread notification${unread === 1 ? "" : "s"}.`}
      actions={<button className="btn ghost small" onClick={() => void markAll()} disabled={!unread}>Mark all read</button>}>
      {toast}
      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={load} />
        : list.length === 0 ? <Empty title="No notifications" text="New applications, interviews and joining updates will appear here." />
        : list.map((n) => {
          const isRead = Boolean(n.read ?? n.isRead);
          return (
            <article className={`notif-row${isRead ? "" : " unread"}`} key={idOf(n)}>
              <div>
                <strong>{str(n, "title")}</strong>
                <p>{str(n, "message", "body")}</p>
                <small className="muted">{pretty(str(n, "type"))} · {fmtDateTime(g(n, "createdAt", "created_at"))}</small>
              </div>
              {!isRead && <button className="btn ghost small" onClick={() => void markRead(n)}>Mark read</button>}
            </article>
          );
        })}
    </AdminShell>
  );
}

/* ================= Users & audit ================= */
export function AdminUsers() {
  const { user } = useAuth();
  const { toast, ok, err } = useToast();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Rec | null>(null);
  const { list: users, loading, error, load } = useList("/users");
  const { list: audit } = useList("/audit-logs");
  const canManage = user?.role === "super_admin" || user?.role === "hr_admin";
  return (
    <AdminShell title="Users & Audit" sub="HR accounts, roles and the activity audit log."
      actions={canManage ? <button className="btn small" onClick={() => setCreating(true)}>+ New user</button> : undefined}>
      {toast}
      {!canManage && <p className="muted">Your role ({roleLabel(user?.role || "")}) can view users but only Super Admin / HR Admin can create or edit them.</p>}
      {loading ? <Loading label="Loading users…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
        <>
          <section className="panel no-pad" style={{ marginBottom: "1.4rem" }}>
            <div className="table-wrap"><table>
              <thead><tr><th>User</th><th>Email</th><th>Role</th><th>Department</th><th>Status</th><th>Last login</th><th></th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={idOf(u)}>
                    <td><strong>{str(u, "name", "fullName")}</strong></td>
                    <td>{str(u, "email")}</td>
                    <td>{roleLabel(str(u, "role"))}</td>
                    <td>{str(u, "departmentName", "department_name", "department") || "—"}</td>
                    <td><Badge value={str(u, "status") || "active"} /></td>
                    <td>{fmtDate(g(u, "lastLoginAt", "last_login_at"))}</td>
                    <td>{canManage && <button className="btn ghost small" onClick={() => setEditing(u)}>Edit</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
          <section className="panel">
            <h3>Audit log</h3>
            {audit.length === 0 ? <Empty title="No audit entries" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
                <tbody>
                  {audit.slice(0, 50).map((a) => (
                    <tr key={idOf(a)}><td>{fmtDateTime(g(a, "createdAt", "created_at"))}</td><td>{str(a, "actor", "userName", "user")}</td>
                      <td>{str(a, "action")}</td><td>{str(a, "entity", "entityType")}</td><td>{str(a, "details", "description")}</td></tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        </>
      )}
      {(creating || editing) && (
        <UserModal user={editing} onClose={() => { setCreating(false); setEditing(null); }}
          onDone={() => { setCreating(false); setEditing(null); ok(editing ? "User updated." : "User created."); void load(); }} notifyErr={err} />
      )}
    </AdminShell>
  );
}

function UserModal({ user, onClose, onDone, notifyErr }: { user: Rec | null; onClose: () => void; onDone: () => void; notifyErr: (t: string) => void }) {
  const [form, setForm] = useState({
    name: str(user, "name", "fullName"), email: str(user, "email"),
    role: str(user, "role") || "hr_executive", departmentName: str(user, "departmentName", "department"),
    status: str(user, "status") || "active", password: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.name.trim().length < 2) return notifyErr("Enter the user's name.");
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return notifyErr("Enter a valid email.");
    if (!user && form.password.length < 6) return notifyErr("Set an initial password (6+ characters).");
    setBusy(true);
    const payload: Rec = { ...form };
    if (!form.password) delete payload.password;
    try {
      if (user) await api.put(`/users/${idOf(user)}`, payload);
      else await api.post("/users", payload);
      onDone();
    } catch (ex) { notifyErr(ex instanceof Error ? ex.message : "Save failed."); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={user ? "Edit user" : "New user"} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name *"><input required value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Email *"><input type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <div className="form-2">
          <Field label="Role"><select value={form.role} onChange={(e) => set("role", e.target.value)}>
            {["super_admin", "hr_admin", "hr_executive", "department_manager", "interviewer", "candidate"].map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select></Field>
          <Field label="Department"><input value={form.departmentName} onChange={(e) => set("departmentName", e.target.value)} /></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => set("status", e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
          <Field label={user ? "Reset password (optional)" : "Initial password *"}><input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /></Field>
        </div>
        <div className="form-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save user"}</button></div>
      </form>
    </Modal>
  );
}

/* ================= Settings ================= */
export function AdminSettings() {
  const { mode, user } = useAuth();
  const { toast, ok } = useToast();
  const [ai, setAi] = useState<Rec | null>(null);
  const [aiError, setAiError] = useState("");
  useEffect(() => {
    api.get("/ai/status").then((r) => setAi(r as Rec)).catch((e) => setAiError(e instanceof Error ? e.message : "AI status unavailable."));
  }, []);
  return (
    <AdminShell title="Settings" sub="Connection, AI and voice configuration — shown honestly, exactly as configured.">
      {toast}
      <div className="admin-grid">
        <section className="panel">
          <h3>Backend connection</h3>
          <dl className="kv-grid">
            <div><dt>Mode</dt><dd>{mode === "demo" ? "Demo (no backend)" : mode === "real" ? "Connected to API" : "Checking…"}</dd></div>
            <div><dt>API base (VITE_API_URL)</dt><dd style={{ wordBreak: "break-all" }}>{API_BASE || "Not configured"}</dd></div>
            <div><dt>TTS service (VITE_TTS_URL)</dt><dd style={{ wordBreak: "break-all" }}>{TTS_URL || "Not configured — browser voice is used"}</dd></div>
            <div><dt>Signed in as</dt><dd>{user?.name} · {roleLabel(user?.role || "")}</dd></div>
          </dl>
          {mode === "demo" && (
            <p className="muted" style={{ marginTop: "1rem" }}>
              Demo mode is active because no backend answered. All data on screen is sample data stored only in this browser.
              Set <code>VITE_API_URL</code> (and <code>VITE_TTS_URL</code>) at build time and redeploy to connect the real backend.
            </p>
          )}
        </section>
        <section className="panel">
          <h3>AI status</h3>
          {aiError ? <p className="err">{aiError}</p> : !ai ? <Loading label="Checking AI status…" /> : (
            <dl className="kv-grid">
              <div><dt>Status</dt><dd>{pretty(str(ai, "status") || "unknown")}</dd></div>
              <div><dt>Configured</dt><dd>{ai.configured ? "Yes" : "No"}</dd></div>
              <div><dt>Provider</dt><dd>{str(ai, "provider") || "—"}</dd></div>
              <div><dt>Model</dt><dd>{str(ai, "model") || "—"}</dd></div>
            </dl>
          )}
          {ai && str(ai, "message") && <p className="muted" style={{ marginTop: "1rem" }}>{str(ai, "message")}</p>}
          <p className="muted small">AI scores and recommendations never decide hiring alone — HR makes every final decision.</p>
        </section>
      </div>
      {mode === "demo" && (
        <section className="panel">
          <h3>Demo data</h3>
          <p className="muted">Reset the sample dataset (17 departments, 24 vacancies, 150 candidates) back to its starting state. Your demo edits in this browser will be cleared.</p>
          <button className="btn danger" onClick={() => { resetDemo(); ok("Demo data reset. Reloading…"); setTimeout(() => window.location.reload(), 700); }}>Reset demo data</button>
          <button className="btn ghost" style={{ marginLeft: ".7rem" }} onClick={() => downloadCsv([{ Note: "Demo export check" }], "demo-check.csv")}>Test CSV download</button>
        </section>
      )}
    </AdminShell>
  );
}
