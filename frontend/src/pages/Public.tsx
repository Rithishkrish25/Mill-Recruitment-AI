/* eslint-disable react-hooks/set-state-in-effect -- page data loading effects */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../services/api";
import { assetUrl } from "../services/config";
import { useAuth } from "../context/AuthContext";
import { DEMO_ACCOUNTS } from "../services/demo";
import { Empty, ErrorBox, Field, IMAGES, Loading, PublicShell, Score, Badge, useToast } from "../components/ui";
import { arr, fmtDate, g, idOf, num, salaryText, stageLabel, str } from "../lib/core";
import type { Rec } from "../lib/core";

const vacTitle = (v: Rec) => str(v, "title", "name", "jobTitle");
const vacDept = (v: Rec) => str(v, "departmentName", "department_name", "department") || "General";
const isPublished = (v: Rec) => ["published", "open", "active"].includes(str(v, "status").toLowerCase() || "published");
const JOB_IMAGES = [IMAGES.spinning, IMAGES.loom, IMAGES.yarnCones, IMAGES.roving, IMAGES.yarnClose, IMAGES.hero];

function useVacancies() {
  const [vacancies, setVacancies] = useState<Rec[]>([]);
  const [departments, setDepartments] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [v, d] = await Promise.all([api.get("/vacancies"), api.get("/departments").catch(() => [])]);
      setVacancies(arr(v).filter(isPublished));
      setDepartments(arr(d));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load open roles."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { vacancies, departments, loading, error, load };
}

function JobCard({ v, i }: { v: Rec; i: number }) {
  const openings = num(v, "openings", "positions", "vacancies") || 1;
  const skills = arr(g(v, "skills")).map(String);
  return (
    <article className="job-card">
      <img src={JOB_IMAGES[i % JOB_IMAGES.length]} alt={`${vacDept(v)} department at a textile mill`} loading="lazy" />
      <div className="job-body">
        <div className="job-top"><span className="chip">{vacDept(v)}</span><span className="openings">{openings} opening{openings === 1 ? "" : "s"}</span></div>
        <h3>{vacTitle(v)}</h3>
        <p className="job-meta">{str(v, "location") || "Textile cluster, Tamil Nadu"} · {str(v, "shift") || "Rotational shift"}</p>
        <p className="job-about">{str(v, "description") || "Join our mill team. Tamil voice interview support available."}</p>
        {skills.length > 0 && <div className="skill-row">{skills.slice(0, 4).map((s) => <span key={s}>{s}</span>)}</div>}
        <div className="job-foot">
          <strong>{salaryText(v)}</strong>
          <Link className="btn small" to={`/jobs/${idOf(v)}`}>View & apply</Link>
        </div>
      </div>
    </article>
  );
}

export function Home() {
  const { vacancies, departments, loading, error, load } = useVacancies();
  const { mode } = useAuth();
  const totalOpenings = vacancies.reduce((n, v) => n + (num(v, "openings") || 1), 0);
  return (
    <PublicShell>
      <main>
        <section className="hero">
          <div className="hero-copy reveal">
            <p className="eyebrow"><span className="dot" /> AI-assisted hiring · Tamil voice support</p>
            <h1>The right hands for every loom, <span className="accent-serif">found faster.</span></h1>
            <p className="lede">Mill Recruitment AI screens spinning, weaving, quality and maintenance candidates in Tamil and English, scores every match with a clear reason, and gives HR one clean pipeline — from first answer to joining day.</p>
            <div className="hero-actions">
              <Link className="btn big" to="/jobs">See open roles →</Link>
              <Link className="btn ghost big" to="/round-one">Try the AI interview · நேர்காணல்</Link>
            </div>
            <div className="hero-stats">
              <div><strong>{loading ? "…" : vacancies.length}</strong><span>{mode === "demo" ? "demo roles open" : "roles open"}</span></div>
              <div><strong>{loading ? "…" : totalOpenings}</strong><span>total openings</span></div>
              <div><strong>{loading ? "…" : departments.length || 17}</strong><span>departments</span></div>
              <div><strong>TA + EN</strong><span>voice interview</span></div>
            </div>
          </div>
          <div className="hero-media reveal">
            <img src={IMAGES.hero} alt="Workers running weaving looms on a textile mill floor" />
            <div className="hero-card">
              <p className="hero-card-title">How scoring works <span className="tag">transparent</span></p>
              <p className="match-why">Skills, experience and interview answers are scored separately and shown to HR with reasons. The AI recommends — <strong>HR always makes the final decision.</strong></p>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="section-head"><p className="eyebrow">How it works</p><h2>From walk-in to joining, in three clear steps</h2></div>
          <div className="steps">
            {[
              ["01", "Apply in minutes", "Pick a role and apply with name, mobile and skills. No long forms, no English-only barrier.", IMAGES.yarnCones, "Rows of yarn cones on winding machines"],
              ["02", "AI interview in Tamil", "Round 1 collects basic details by voice in Tamil or English. Round 2 asks department questions.", IMAGES.loom, "A technician adjusting a weaving loom"],
              ["03", "HR decides with proof", "Every candidate lands in one pipeline with score, answers and stage — shortlist with full information.", IMAGES.spinning, "A spinning mill aisle with yarn cones"],
            ].map(([n, t, d, img, alt]) => (
              <article className="step-card" key={n}>
                <img src={img} alt={alt} loading="lazy" />
                <div className="step-body"><span className="step-num">{n}</span><h3>{t}</h3><p>{d}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section className="section tint">
          <div className="split">
            <img className="split-img" src={IMAGES.roving} alt="Roving transport system inside a spinning mill" loading="lazy" />
            <div>
              <p className="eyebrow">Why mills use it</p>
              <h2>Built for the shop floor, not the boardroom</h2>
              <ul className="ticks">
                <li><strong>Tamil-first screening</strong> — good operators are not filtered out by English.</li>
                <li><strong>Explainable scores</strong> — skills, experience and answers shown separately. No black box.</li>
                <li><strong>Department-wise questions</strong> — spinning, weaving, quality, safety and shift readiness.</li>
                <li><strong>One pipeline</strong> — applied to joined, across 14 clear stages.</li>
              </ul>
              <Link className="btn" to="/admin">Open HR dashboard →</Link>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="section-head row">
            <div><p className="eyebrow">Departments</p><h2>Every department, one hiring system</h2></div>
            <Link className="btn ghost" to="/jobs">All open roles</Link>
          </div>
          {loading ? <Loading label="Loading departments…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
            <div className="dept-grid">
              {departments.slice(0, 12).map((d) => {
                const count = vacancies.filter((v) => str(v, "departmentId", "department_id") === idOf(d)).length;
                return (
                  <article className="dept-card" key={idOf(d)}>
                    <h3>{str(d, "name")}</h3>
                    <p>{count ? `${count} open role${count === 1 ? "" : "s"}` : "No open roles right now"}</p>
                    <Link className="link-btn" to={`/jobs?department=${idOf(d)}`}>View roles →</Link>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="section">
          <div className="section-head row">
            <div><p className="eyebrow">Open roles</p><h2>Start with a role that fits your skill</h2></div>
            <Link className="btn ghost" to="/jobs">See all jobs</Link>
          </div>
          {loading ? <Loading label="Loading open roles…" /> : error ? <ErrorBox message={error} onRetry={load} />
            : vacancies.length === 0 ? <Empty title="No open roles right now" text="Please check again soon, or start the AI interview and HR will match you." action={<Link className="btn" to="/round-one">Start AI interview</Link>} />
            : <div className="job-grid">{vacancies.slice(0, 6).map((v, i) => <JobCard key={idOf(v)} v={v} i={i} />)}</div>}
        </section>

        <section className="cta-band">
          <img src={IMAGES.yarnClose} alt="" aria-hidden="true" />
          <div className="cta-inner">
            <h2>Ready to apply? விண்ணப்பிக்க தயாரா?</h2>
            <p>Apply online in minutes, then complete your Tamil voice interview from your phone.</p>
            <div className="hero-actions center">
              <Link className="btn light big" to="/jobs">Apply for a role</Link>
              <Link className="btn outline-light big" to="/round-one">Start Round 1</Link>
            </div>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}

export function Jobs() {
  const { vacancies, departments, loading, error, load } = useVacancies();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const dept = params.get("department") || "";
  const filtered = vacancies.filter((v) =>
    (!dept || str(v, "departmentId", "department_id") === dept) &&
    (!search || `${vacTitle(v)} ${vacDept(v)} ${arr(g(v, "skills")).join(" ")}`.toLowerCase().includes(search.toLowerCase())));
  return (
    <PublicShell>
      <main className="page">
        <div className="page-head">
          <p className="eyebrow">Open roles</p>
          <h1>Jobs at the mill</h1>
          <p>Search by role or skill, filter by department, and apply online. Interview support is available in Tamil and English.</p>
        </div>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search role, department or skill… (e.g. loom, quality)" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search jobs" />
          <div className="filter-row">
            <button className={`filter${!dept ? " active" : ""}`} onClick={() => setParams({})}>All departments</button>
            {departments.map((d) => (
              <button key={idOf(d)} className={`filter${dept === idOf(d) ? " active" : ""}`} onClick={() => setParams({ department: idOf(d) })}>{str(d, "name")}</button>
            ))}
          </div>
        </div>
        {loading ? <Loading label="Loading jobs…" /> : error ? <ErrorBox message={error} onRetry={load} />
          : filtered.length === 0 ? <Empty title="No roles match your search" text="Try a different skill or department, or clear the filters." action={<button className="btn" onClick={() => { setSearch(""); setParams({}); }}>Clear filters</button>} />
          : <div className="job-grid">{filtered.map((v, i) => <JobCard key={idOf(v)} v={v} i={i} />)}</div>}
      </main>
    </PublicShell>
  );
}

export function JobDetail() {
  const { id } = useParams();
  const [v, setV] = useState<Rec | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get(`/vacancies/${id}`).then(setV).catch((e) => setError(e instanceof Error ? e.message : "Role not found.")).finally(() => setLoading(false));
  }, [id]);
  return (
    <PublicShell>
      <main className="page narrow">
        {loading ? <Loading label="Loading role…" /> : error || !v ? <ErrorBox message={error || "Role not found."} />
          : (
            <article className="form-card">
              <img src={IMAGES.loom} alt={`${vacDept(v)} department`} style={{ borderRadius: 18, height: 280, width: "100%", objectFit: "cover" }} />
              <div><span className="chip">{vacDept(v)}</span> <Badge value={str(v, "status") || "published"} /></div>
              <h1 style={{ fontSize: "2rem" }}>{vacTitle(v)}</h1>
              <dl className="kv-grid">
                <div><dt>Location</dt><dd>{str(v, "location") || "Textile cluster, Tamil Nadu"}</dd></div>
                <div><dt>Shift</dt><dd>{str(v, "shift") || "Rotational"}</dd></div>
                <div><dt>Experience</dt><dd>{num(v, "experienceMin", "experience_min")}–{num(v, "experienceMax", "experience_max") || 5} years</dd></div>
                <div><dt>Salary</dt><dd>{salaryText(v)}</dd></div>
                <div><dt>Openings</dt><dd>{num(v, "openings") || 1}</dd></div>
                <div><dt>Apply before</dt><dd>{fmtDate(g(v, "closingDate", "closing_date"))}</dd></div>
              </dl>
              <div><h3>About the role</h3><p>{str(v, "description")}</p></div>
              {str(v, "responsibilities") && <div><h3>Responsibilities</h3><p>{str(v, "responsibilities")}</p></div>}
              {str(v, "requirements") && <div><h3>Requirements</h3><p>{str(v, "requirements")}</p></div>}
              {arr(g(v, "skills")).length > 0 && <div className="skill-row">{arr(g(v, "skills")).map((s) => <span key={String(s)}>{String(s)}</span>)}</div>}
              <div className="toolbar-row">
                <Link className="btn big" to={`/apply?vacancy=${idOf(v)}`}>Apply for this role →</Link>
                <Link className="btn ghost big" to="/jobs">Back to jobs</Link>
              </div>
            </article>
          )}
      </main>
    </PublicShell>
  );
}

const EDU_OPTIONS = ["SSLC", "Higher Secondary", "ITI — Fitter", "ITI — Electrician", "ITI — Weaver", "Diploma — Textile", "Diploma — EEE", "Diploma — Mechanical", "B.Sc — Textile", "B.E / B.Tech", "B.Com", "MBA — HR", "Other"];

export function Apply() {
  const { vacancies, loading, error, load } = useVacancies();
  const [params] = useSearchParams();
  const { toast, ok, err } = useToast();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Rec | null>(null);
  const [errors, setErrors] = useState<Rec>({});
  const [form, setForm] = useState({
    vacancyId: params.get("vacancy") || "", fullName: "", phone: "", email: "", age: "", gender: "",
    city: "", address: "", education: "", experienceYears: "0", previousCompany: "", skills: "",
    expectedSalary: "", noticePeriod: "Immediate", shiftPreference: "Rotational", languages: "Tamil",
    source: "Job page", consent: false,
  });
  useEffect(() => { if (!form.vacancyId && vacancies.length) setForm((f) => ({ ...f, vacancyId: params.get("vacancy") || idOf(vacancies[0]) })); }, [vacancies, params, form.vacancyId]);
  const selected = vacancies.find((v) => idOf(v) === form.vacancyId);
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const er: Rec = {};
    if (!form.vacancyId) er.vacancyId = "Please select a role.";
    if (form.fullName.trim().length < 3) er.fullName = "Please enter your full name.";
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ""))) er.phone = "Enter a valid 10-digit mobile number.";
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) er.email = "That email does not look right.";
    if (!form.education) er.education = "Please select your education.";
    if (form.age && (Number(form.age) < 18 || Number(form.age) > 65)) er.age = "Age must be between 18 and 65.";
    if (!form.consent) er.consent = "Please confirm consent to continue.";
    setErrors(er);
    if (Object.keys(er).length) { err("Please fix the highlighted fields."); return; }
    setBusy(true);
    try {
      const cand = await api.post("/candidates", {
        ...form, age: form.age ? Number(form.age) : null,
        experienceYears: Number(form.experienceYears) || 0,
        expectedSalary: form.expectedSalary ? Number(form.expectedSalary) : null,
        departmentId: selected ? str(selected, "departmentId", "department_id") : undefined,
        skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setDone(cand as Rec);
      ok("Application submitted successfully.");
    } catch (ex) {
      if (ex instanceof ApiError && ex.status === 409) err(`${ex.message} You may already have applied — sign in to see your status.`);
      else err(ex instanceof Error ? ex.message : "Application failed. Please try again.");
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <PublicShell>
        <main className="page narrow">{toast}
          <div className="success-card">
            <div className="success-icon">✓</div>
            <h1>Application received</h1>
            <p>Thank you, {str(done, "fullName", "name")}. HR will review your application for <strong>{selected ? vacTitle(selected) : "the selected role"}</strong>.</p>
            <p className="app-id">Candidate code: <strong>{str(done, "candidateCode", "candidate_code") || idOf(done)}</strong></p>
            <p className="muted">Next step: complete Round 1 — basic details by voice in Tamil or English. It takes about 3 minutes.</p>
            <div className="hero-actions center">
              <Link className="btn big" to={`/round-one?candidate=${idOf(done)}`}>Start Round 1 →</Link>
              <Link className="btn ghost big" to="/candidate">My application status</Link>
            </div>
          </div>
        </main>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <main className="page">{toast}
        <div className="page-head">
          <p className="eyebrow">Apply · விண்ணப்பிக்கவும்</p>
          <h1>Apply for a role</h1>
          <p>Fill your details once. HR uses them only for recruitment. You can apply as a guest — creating an account lets you track your status.</p>
        </div>
        {loading ? <Loading label="Loading roles…" /> : error ? <ErrorBox message={error} onRetry={load} /> : (
          <div className="apply-grid">
            <aside className="apply-side">
              <img src={IMAGES.yarnCones} alt="Yarn cones on winding machines" />
              <div className="apply-side-body">
                <span className="chip">{selected ? vacDept(selected) : "Select a role"}</span>
                <h2 style={{ marginTop: ".6rem" }}>{selected ? vacTitle(selected) : "Choose a vacancy"}</h2>
                {selected && (
                  <dl>
                    <div><dt>Salary</dt><dd>{salaryText(selected)}</dd></div>
                    <div><dt>Shift</dt><dd>{str(selected, "shift")}</dd></div>
                    <div><dt>Openings</dt><dd>{num(selected, "openings") || 1}</dd></div>
                    <div><dt>Apply before</dt><dd>{fmtDate(g(selected, "closingDate", "closing_date"))}</dd></div>
                  </dl>
                )}
                <p className="muted small">After applying, complete the Tamil/English voice interview. No fee is ever charged for applying.</p>
              </div>
            </aside>
            <form className="form-card" onSubmit={submit} noValidate>
              <Field label="Role you are applying for *" error={errors.vacancyId}>
                <select value={form.vacancyId} onChange={(e) => set("vacancyId", e.target.value)} required>
                  <option value="">Select a role…</option>
                  {vacancies.map((v) => <option key={idOf(v)} value={idOf(v)}>{vacTitle(v)} — {vacDept(v)}</option>)}
                </select>
              </Field>
              <div className="form-2">
                <Field label="Full name *" error={errors.fullName}><input value={form.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="e.g. Arun Kumar" autoComplete="name" /></Field>
                <Field label="Mobile number *" error={errors.phone}><input value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="10-digit mobile" inputMode="tel" autoComplete="tel" /></Field>
                <Field label="Email" error={errors.email}><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="you@example.in" autoComplete="email" /></Field>
                <Field label="Age" error={errors.age}><input type="number" min={18} max={65} value={form.age} onChange={(e) => set("age", e.target.value)} /></Field>
                <Field label="Gender">
                  <select value={form.gender} onChange={(e) => set("gender", e.target.value)}>
                    <option value="">Select…</option><option>Female</option><option>Male</option><option>Other</option>
                  </select>
                </Field>
                <Field label="Town / City"><input value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="e.g. Virudhunagar" /></Field>
              </div>
              <Field label="Address"><textarea rows={2} value={form.address} onChange={(e) => set("address", e.target.value)} /></Field>
              <div className="form-2">
                <Field label="Education *" error={errors.education}>
                  <select value={form.education} onChange={(e) => set("education", e.target.value)}>
                    <option value="">Select…</option>{EDU_OPTIONS.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </Field>
                <Field label="Experience (years)"><input type="number" min={0} max={40} value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} /></Field>
                <Field label="Previous company"><input value={form.previousCompany} onChange={(e) => set("previousCompany", e.target.value)} placeholder="If any" /></Field>
                <Field label="Skills" hint="Separate with commas — e.g. Ring frame, Doffing">
                  <input value={form.skills} onChange={(e) => set("skills", e.target.value)} />
                </Field>
                <Field label="Expected salary (₹/month)"><input type="number" min={0} value={form.expectedSalary} onChange={(e) => set("expectedSalary", e.target.value)} /></Field>
                <Field label="Notice period">
                  <select value={form.noticePeriod} onChange={(e) => set("noticePeriod", e.target.value)}>
                    <option>Immediate</option><option>7 days</option><option>15 days</option><option>30 days</option>
                  </select>
                </Field>
                <Field label="Shift preference">
                  <select value={form.shiftPreference} onChange={(e) => set("shiftPreference", e.target.value)}>
                    <option>Rotational</option><option>General</option><option>Night ok</option><option>Any</option>
                  </select>
                </Field>
                <Field label="Languages"><input value={form.languages} onChange={(e) => set("languages", e.target.value)} placeholder="Tamil, English" /></Field>
              </div>
              <label className="consent">
                <input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)} />
                <span>I confirm my details are correct and I agree to be contacted about this application. எனது விவரங்கள் சரியானவை என உறுதிப்படுத்துகிறேன். *</span>
              </label>
              {errors.consent && <p className="err">{errors.consent}</p>}
              <button className="btn big full" type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit application →"}</button>
            </form>
          </div>
        )}
      </main>
    </PublicShell>
  );
}

/* ---------------- Auth pages ---------------- */

function AuthLayout({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <PublicShell>
      <main className="auth-grid">
        <div className="auth-media"><img src={IMAGES.spinning} alt="Spinning mill aisle with rows of machines" /></div>
        <div>
          <p className="eyebrow">Mill Recruitment AI</p>
          <h1 style={{ fontSize: "2.1rem" }}>{title}</h1>
          <p className="lede" style={{ marginBottom: "1.4rem" }}>{sub}</p>
          {children}
        </div>
      </main>
    </PublicShell>
  );
}

export function Login() {
  const { login, mode } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { toast, err } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  async function doLogin(em: string, pw: string) {
    setBusy(true);
    try {
      const u = await login(em, pw);
      const next = params.get("next");
      navigate(next || (u.role === "candidate" ? "/candidate" : "/admin"));
    } catch (e) { err(e instanceof Error ? e.message : "Sign in failed."); }
    finally { setBusy(false); }
  }
  return (
    <AuthLayout title="Sign in" sub="HR team and candidates sign in here.">
      {toast}
      <form className="form-card" onSubmit={(e) => { e.preventDefault(); void doLogin(email, password); }}>
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.in" /></Field>
        <Field label="Password"><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
        <button className="btn big full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted small" style={{ margin: 0 }}>
          <Link className="link-btn" to="/forgot-password">Forgot password?</Link> · New candidate? <Link className="link-btn" to="/register">Create account</Link> · <Link className="link-btn" to="/jobs">Apply as guest</Link>
        </p>
      </form>
      {mode === "demo" && (
        <div className="demo-accounts" style={{ marginTop: "1rem" }}>
          <strong>Demo accounts (demo mode only)</strong>
          <span className="small muted">Tap to sign in. These exist only in this browser's sample data.</span>
          {DEMO_ACCOUNTS.map((a) => (
            <button key={a.email} type="button" disabled={busy} onClick={() => void doLogin(a.email, a.password)}>
              {a.label} — {a.email} / {a.password}
            </button>
          ))}
        </div>
      )}
    </AuthLayout>
  );
}

export function Register() {
  const { register, mode } = useAuth();
  const navigate = useNavigate();
  const { toast, err } = useToast();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.name.trim().length < 3) return err("Please enter your full name.");
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return err("Enter a valid email.");
    if (form.phone && !/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ""))) return err("Enter a valid 10-digit mobile number.");
    if (form.password.length < 6) return err("Password must be at least 6 characters.");
    if (form.password !== form.confirm) return err("Passwords do not match.");
    setBusy(true);
    try { await register(form.name, form.email, form.password, form.phone); navigate("/candidate"); }
    catch (ex) { err(ex instanceof Error ? ex.message : "Registration failed."); }
    finally { setBusy(false); }
  }
  return (
    <AuthLayout title="Create candidate account" sub="Track your application and interview status in one place.">
      {toast}
      <form className="form-card" onSubmit={submit}>
        <Field label="Full name *"><input required value={form.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></Field>
        <Field label="Email *"><input type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" /></Field>
        <Field label="Mobile number"><input value={form.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" autoComplete="tel" /></Field>
        <div className="form-2">
          <Field label="Password *"><input type="password" required value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Confirm password *"><input type="password" required value={form.confirm} onChange={(e) => set("confirm", e.target.value)} autoComplete="new-password" /></Field>
        </div>
        <button className="btn big full" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
        <p className="muted small" style={{ margin: 0 }}>Already have an account? <Link className="link-btn" to="/login">Sign in</Link>{mode === "demo" ? " · Demo mode: account is stored only in this browser." : ""}</p>
      </form>
    </AuthLayout>
  );
}

export function ForgotPassword() {
  const { toast, ok, err } = useToast();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return err("Enter a valid email.");
    setBusy(true);
    try {
      const res = await api.post("/auth/forgot-password", { email });
      setSent(str(res as Rec, "message") || "If an account exists for this email, a reset link has been sent.");
      ok("Request submitted.");
    } catch (ex) { err(ex instanceof Error ? ex.message : "Could not submit request."); }
    finally { setBusy(false); }
  }
  return (
    <AuthLayout title="Forgot password" sub="Enter your account email and we will send a reset link.">
      {toast}
      <form className="form-card" onSubmit={submit}>
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
        {sent && <p className="muted" role="status">{sent}</p>}
        <button className="btn big full" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
        <p className="muted small" style={{ margin: 0 }}><Link className="link-btn" to="/login">Back to sign in</Link></p>
      </form>
    </AuthLayout>
  );
}

/* ---------------- Candidate home ---------------- */

const TRACK = ["applied", "shortlisted", "round1_completed", "round2_completed", "hr_review", "selected", "joined"];
export function CandidateHome() {
  const { user, mode } = useAuth();
  const [apps, setApps] = useState<Rec[]>([]);
  const [interviews, setInterviews] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const cid = user ? str(user, "candidateId", "candidate_id") : "";
      const [a, i] = await Promise.all([
        api.get(cid ? `/applications?candidateId=${cid}` : "/applications").catch(() => []),
        api.get(cid ? `/interviews?candidateId=${cid}` : "/interviews").catch(() => []),
      ]);
      let list = arr(a);
      if (user?.role === "candidate" && !cid) list = list.filter((x) => str(x, "candidateName") === user.name);
      setApps(list);
      setInterviews(arr(i).filter((x) => !cid || str(x, "candidateId", "candidate_id") === cid));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load your application."); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const app = apps[0];
  const stage = app ? str(app, "stage", "status") : "";
  const trackIdx = useMemo(() => {
    const order = ["applied", "application_review", "shortlisted", "round1_pending", "round1_completed", "round2_pending", "round2_completed", "hr_review", "selected", "offer_released", "offer_accepted", "joined"];
    const idx = order.indexOf(stage);
    return TRACK.map((t) => order.indexOf(t) <= idx);
  }, [stage]);

  return (
    <PublicShell>
      <main className="page">
        <div className="page-head">
          <p className="eyebrow">My application · எனது விண்ணப்பம்</p>
          <h1>Vanakkam{user ? `, ${user.name.split(" ")[0]}` : ""}</h1>
          <p>Track your application stage and complete your interview rounds here.{mode === "demo" ? " (Demo data — stored only in this browser.)" : ""}</p>
        </div>
        {loading ? <Loading label="Loading your application…" /> : error ? <ErrorBox message={error} onRetry={load} /> : !app ? (
          <Empty title="No application found yet" text="Apply for a role first, then your status will appear here."
            action={<div className="toolbar-row" style={{ justifyContent: "center" }}><Link className="btn" to="/jobs">See open roles</Link><Link className="btn ghost" to="/round-one">Start Round 1</Link></div>} />
        ) : (
          <>
            <section className="panel" style={{ marginBottom: "1.4rem" }}>
              <div className="toolbar-row">
                <div>
                  <h2 style={{ margin: 0 }}>{str(app, "vacancyTitle", "role") || "Application"}</h2>
                  <p className="muted" style={{ margin: ".3rem 0 0" }}>{str(app, "departmentName", "department")} · Applied {fmtDate(g(app, "appliedAt", "createdAt", "created_at"))}</p>
                </div>
                <span className="spacer" />
                <Badge value={stage} />
                <Score value={num(app, "score") || null} />
              </div>
              {stage === "rejected" ? <p style={{ marginTop: "1rem" }}>HR has closed this application. You are welcome to apply for another suitable role.</p>
                : stage === "on_hold" ? <p style={{ marginTop: "1rem" }}>Your application is on hold. HR will contact you when a suitable opening is ready.</p>
                : (
                  <div className="stage-track" aria-label={`Current stage: ${stageLabel(stage)}`}>
                    {TRACK.map((t, i) => (
                      <span key={t} className={`stage-step${trackIdx[i] ? (t === stage || (i === TRACK.length - 1 && stage === "joined") ? " now" : " done") : ""}`}>
                        {trackIdx[i] ? "✓ " : ""}{stageLabel(t)}
                      </span>
                    ))}
                  </div>
                )}
              <p className="muted small">AI score is a recommendation only — HR makes the final decision.</p>
            </section>

            <div className="big-actions">
              <article className="action-card">
                <h3>Round 1 — Basic details</h3>
                <p className="muted">Voice interview in Tamil or English: name, age, education, experience and photo.</p>
                <Link className="btn" to="/round-one">{["round1_completed", "round2_pending", "round2_completed", "hr_review", "selected", "joined"].includes(stage) ? "Round 1 completed ✓ — redo" : "Start Round 1 →"}</Link>
              </article>
              <article className="action-card">
                <h3>Round 2 — Department questions</h3>
                <p className="muted">Technical and safety questions for your department. Answer by voice, text or options.</p>
                <Link className="btn" to={`/round-two?application=${idOf(app)}`}>{["round2_completed", "hr_review", "selected", "joined"].includes(stage) ? "Round 2 completed ✓ — view / redo" : "Start Round 2 →"}</Link>
              </article>
            </div>

            {interviews.length > 0 && (
              <section className="panel" style={{ marginTop: "1.4rem" }}>
                <h3>Your interviews</h3>
                <div className="table-wrap"><table>
                  <thead><tr><th>Role</th><th>When</th><th>Mode</th><th>Interviewer</th><th>Status</th></tr></thead>
                  <tbody>
                    {interviews.map((i) => (
                      <tr key={idOf(i)}>
                        <td>{str(i, "vacancyTitle", "vacancy_title", "role")}</td>
                        <td>{fmtDate(g(i, "scheduledAt", "scheduled_at"))}</td>
                        <td>{str(i, "mode")}</td>
                        <td>{str(i, "interviewerName", "interviewer")}</td>
                        <td><Badge value={str(i, "status")} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </section>
            )}
            {assetUrl(str(app, "photoUrl")) && null}
          </>
        )}
      </main>
    </PublicShell>
  );
}
