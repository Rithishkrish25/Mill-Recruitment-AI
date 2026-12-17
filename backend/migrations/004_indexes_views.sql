-- 004_indexes_views.sql
-- Indexes + alias views. Candidate phone/email get NON-unique indexes on
-- purpose: legacy data may contain duplicates, so a unique index could fail
-- to build on the live DB. Duplicate detection is enforced in the app layer
-- (409 with the existing candidate). See backend/README.md.

CREATE INDEX IF NOT EXISTS idx_candidates_phone ON candidates (phone);
CREATE INDEX IF NOT EXISTS idx_candidates_email ON candidates (email);
CREATE INDEX IF NOT EXISTS idx_candidates_status ON candidates (status);
CREATE INDEX IF NOT EXISTS idx_candidates_source ON candidates (source);
CREATE INDEX IF NOT EXISTS idx_candidates_stage ON candidates (current_stage);
CREATE INDEX IF NOT EXISTS idx_candidates_department ON candidates (preferred_department_id);
CREATE INDEX IF NOT EXISTS idx_candidates_created ON candidates (created_at);
CREATE INDEX IF NOT EXISTS idx_applications_candidate ON applications (candidate_id);
CREATE INDEX IF NOT EXISTS idx_applications_vacancy ON applications (vacancy_id);
CREATE INDEX IF NOT EXISTS idx_applications_stage ON applications (stage);
CREATE INDEX IF NOT EXISTS idx_applications_department ON applications (department_id);
CREATE INDEX IF NOT EXISTS idx_applications_created ON applications (created_at);
CREATE INDEX IF NOT EXISTS idx_vacancies_status ON vacancies (status);
CREATE INDEX IF NOT EXISTS idx_vacancies_department ON vacancies (department_id);
CREATE INDEX IF NOT EXISTS idx_interviews_candidate ON interviews (candidate_id);
CREATE INDEX IF NOT EXISTS idx_interviews_application ON interviews (application_id);
CREATE INDEX IF NOT EXISTS idx_interviews_scheduled ON interviews (scheduled_at);
CREATE INDEX IF NOT EXISTS idx_interviews_interviewer ON interviews (interviewer_id);
CREATE INDEX IF NOT EXISTS idx_interviews_status ON interviews (status);
CREATE INDEX IF NOT EXISTS idx_questions_department ON questions (department_id);
CREATE INDEX IF NOT EXISTS idx_questions_role ON questions (job_role_id);
CREATE INDEX IF NOT EXISTS idx_questions_active ON questions (is_active);
CREATE INDEX IF NOT EXISTS idx_answers_round ON candidate_answers (round_id);
CREATE INDEX IF NOT EXISTS idx_assignments_interviewer ON interview_assignments (interviewer_id);
CREATE INDEX IF NOT EXISTS idx_assignments_interview ON interview_assignments (interview_id);
CREATE INDEX IF NOT EXISTS idx_history_candidate ON candidate_status_history (candidate_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_documents_candidate ON candidate_documents (candidate_id);
CREATE INDEX IF NOT EXISTS idx_evaluations_round ON interview_evaluations (round_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
CREATE INDEX IF NOT EXISTS idx_job_roles_department ON job_roles (department_id);

-- Alias views for the enterprise naming (existing tables keep their names).
CREATE OR REPLACE VIEW interview_questions AS SELECT * FROM questions;
CREATE OR REPLACE VIEW interview_answers AS SELECT * FROM candidate_answers;
