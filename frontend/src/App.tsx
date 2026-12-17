import type { ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { HR_ROLES } from "./lib/core";
import { DemoBanner, Empty, Loading, PublicShell } from "./components/ui";
import { Apply, CandidateHome, ForgotPassword, Home, JobDetail, Jobs, Login, Register } from "./pages/Public";
import RoundOne from "./pages/RoundOne";
import RoundTwo from "./pages/RoundTwo";
import { AdminCandidates, AdminDashboard, AdminPipeline } from "./pages/Admin";
import {
  AdminDepartments, AdminInterviews, AdminNotifications, AdminOnboarding,
  AdminQuestions, AdminReports, AdminSettings, AdminUsers, AdminVacancies,
} from "./pages/AdminMore";

function RequireHr({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PublicShell><main className="page"><Loading label="Checking your sign-in…" /></main></PublicShell>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (!HR_ROLES.includes(user.role)) {
    return (
      <PublicShell>
        <main className="page narrow">
          <Empty title="HR access only" text="This area is for the HR team. Your candidate application and interviews are on your status page."
            action={<Link className="btn" to="/candidate">Go to my application</Link>} />
        </main>
      </PublicShell>
    );
  }
  return <>{children}</>;
}

function RequireCandidate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PublicShell><main className="page"><Loading label="Checking your sign-in…" /></main></PublicShell>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children}</>;
}

function NotFound() {
  return (
    <PublicShell>
      <main className="page narrow">
        <Empty title="Page not found" text="That page does not exist. Go back home or see open roles."
          action={<div className="toolbar-row" style={{ justifyContent: "center" }}><Link className="btn" to="/">Home</Link><Link className="btn ghost" to="/jobs">Open roles</Link></div>} />
      </main>
    </PublicShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public / candidate */}
          <Route path="/" element={<Home />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="/apply" element={<Apply />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/candidate" element={<RequireCandidate><CandidateHome /></RequireCandidate>} />
          <Route path="/round-one" element={<><DemoBanner /><RoundOne /></>} />
          <Route path="/round-two" element={<RoundTwo />} />

          {/* HR admin */}
          <Route path="/admin" element={<RequireHr><AdminDashboard /></RequireHr>} />
          <Route path="/admin/candidates" element={<RequireHr><AdminCandidates /></RequireHr>} />
          <Route path="/admin/pipeline" element={<RequireHr><AdminPipeline /></RequireHr>} />
          <Route path="/admin/vacancies" element={<RequireHr><AdminVacancies /></RequireHr>} />
          <Route path="/admin/departments" element={<RequireHr><AdminDepartments /></RequireHr>} />
          <Route path="/admin/interviews" element={<RequireHr><AdminInterviews /></RequireHr>} />
          <Route path="/admin/questions" element={<RequireHr><AdminQuestions /></RequireHr>} />
          <Route path="/admin/reports" element={<RequireHr><AdminReports /></RequireHr>} />
          <Route path="/admin/onboarding" element={<RequireHr><AdminOnboarding /></RequireHr>} />
          <Route path="/admin/notifications" element={<RequireHr><AdminNotifications /></RequireHr>} />
          <Route path="/admin/users" element={<RequireHr><AdminUsers /></RequireHr>} />
          <Route path="/admin/settings" element={<RequireHr><AdminSettings /></RequireHr>} />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
