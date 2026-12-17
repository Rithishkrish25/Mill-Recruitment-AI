-- 003_recruitment.sql
-- Vacancies, applications (14-stage pipeline), documents, assignments,
-- status history, notifications, onboarding, audit, import jobs,
-- password reset tokens, overall interview evaluations, round questions.

CREATE TABLE IF NOT EXISTS vacancies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id),
    department_id UUID REFERENCES departments(id),
    job_role_id UUID REFERENCES job_roles(id),
    title VARCHAR(200) NOT NULL,
    code VARCHAR(50) UNIQUE,
    description TEXT,
    responsibilities TEXT,
    requirements TEXT,
    location VARCHAR(200),
    employment_type VARCHAR(50) NOT NULL DEFAULT 'full_time',
    shift VARCHAR(100),
    openings INTEGER NOT NULL DEFAULT 1,
    experience_min NUMERIC(5,2),
    experience_max NUMERIC(5,2),
    salary_min NUMERIC(12,2),
    salary_max NUMERIC(12,2),
    qualification VARCHAR(200),
    skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(30) NOT NULL DEFAULT 'draft',
    published_at TIMESTAMPTZ,
    closing_date DATE,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    vacancy_id UUID REFERENCES vacancies(id),
    department_id UUID REFERENCES departments(id),
    job_role_id UUID REFERENCES job_roles(id),
    stage VARCHAR(40) NOT NULL DEFAULT 'applied',
    source VARCHAR(50) NOT NULL DEFAULT 'direct',
    cover_note TEXT,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One application per candidate per vacancy (new table, so this is safe).
CREATE UNIQUE INDEX IF NOT EXISTS uq_applications_candidate_vacancy
    ON applications (candidate_id, vacancy_id) WHERE vacancy_id IS NOT NULL;

ALTER TABLE interviews ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES applications(id);

CREATE TABLE IF NOT EXISTS candidate_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    document_type VARCHAR(80) NOT NULL DEFAULT 'other',
    file_name VARCHAR(300) NOT NULL,
    stored_path TEXT NOT NULL,
    mime_type VARCHAR(150),
    size_bytes INTEGER,
    consent_given BOOLEAN NOT NULL DEFAULT FALSE,
    verification_status VARCHAR(30) NOT NULL DEFAULT 'pending',
    uploaded_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
    round_id UUID REFERENCES interview_rounds(id) ON DELETE CASCADE,
    interviewer_id UUID NOT NULL REFERENCES users(id),
    assignment_role VARCHAR(50) NOT NULL DEFAULT 'interviewer',
    status VARCHAR(30) NOT NULL DEFAULT 'assigned',
    assigned_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_round_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id UUID NOT NULL REFERENCES interview_rounds(id) ON DELETE CASCADE,
    question_id UUID NOT NULL REFERENCES questions(id),
    display_order INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (round_id, question_id)
);

CREATE TABLE IF NOT EXISTS candidate_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    application_id UUID REFERENCES applications(id) ON DELETE CASCADE,
    from_stage VARCHAR(40),
    to_stage VARCHAR(40) NOT NULL,
    changed_by UUID REFERENCES users(id),
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    recipient_role VARCHAR(30),
    candidate_id UUID REFERENCES candidates(id) ON DELETE CASCADE,
    type VARCHAR(60) NOT NULL DEFAULT 'info',
    title VARCHAR(250) NOT NULL,
    message TEXT NOT NULL,
    link VARCHAR(500),
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS onboarding_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    candidate_id UUID NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    application_id UUID UNIQUE REFERENCES applications(id),
    department_id UUID REFERENCES departments(id),
    job_role_id UUID REFERENCES job_roles(id),
    joining_date DATE,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id),
    user_email VARCHAR(150),
    role VARCHAR(30),
    action VARCHAR(100) NOT NULL,
    entity VARCHAR(100) NOT NULL,
    entity_id VARCHAR(100),
    details JSONB,
    ip VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS import_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    import_type VARCHAR(50) NOT NULL DEFAULT 'candidates',
    file_name VARCHAR(300),
    status VARCHAR(30) NOT NULL DEFAULT 'completed',
    total_rows INTEGER NOT NULL DEFAULT 0,
    success_count INTEGER NOT NULL DEFAULT 0,
    duplicate_count INTEGER NOT NULL DEFAULT 0,
    invalid_count INTEGER NOT NULL DEFAULT 0,
    report JSONB,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
    round_id UUID REFERENCES interview_rounds(id) ON DELETE CASCADE,
    application_id UUID REFERENCES applications(id),
    candidate_id UUID REFERENCES candidates(id),
    method VARCHAR(30) NOT NULL DEFAULT 'rubric',
    overall_score NUMERIC(6,2) NOT NULL DEFAULT 0,
    technical_score NUMERIC(6,2),
    relevance_score NUMERIC(6,2),
    understanding_score NUMERIC(6,2),
    practical_score NUMERIC(6,2),
    problem_solving_score NUMERIC(6,2),
    communication_score NUMERIC(6,2),
    strengths JSONB,
    gaps JSONB,
    follow_up_questions JSONB,
    summary TEXT,
    reasoning TEXT,
    recommendation VARCHAR(40),
    answer_refs JSONB,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
