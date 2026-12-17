-- 002_enterprise_core.sql
-- Organizations, departments, question categories + extensions to
-- users / job_roles / candidates / interviews / interview_rounds /
-- questions / candidate_answers / answer_evaluations.
-- Roles/permissions: role is an enum-in-code (users.role) with a permission
-- map in src/lib/auth.ts; no roles/permissions tables by design.
-- questions.question_type keeps its legacy meaning (BASIC / DOMAIN scope);
-- the answer format (mcq / text / voice) is questions.response_type.

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    code VARCHAR(50) UNIQUE,
    address TEXT,
    phone VARCHAR(30),
    email VARCHAR(150),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id),
    name VARCHAR(150) NOT NULL UNIQUE,
    code VARCHAR(50) UNIQUE,
    description TEXT,
    manager_id UUID REFERENCES users(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS question_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL UNIQUE,
    description TEXT,
    department_id UUID REFERENCES departments(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- users extensions
ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS candidate_id UUID REFERENCES candidates(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- job_roles extensions
ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id);
ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS code VARCHAR(50);
ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS level VARCHAR(50);
ALTER TABLE job_roles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- candidates extensions
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS district VARCHAR(100);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS state VARCHAR(100);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS pin_code VARCHAR(10);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS qualification VARCHAR(200);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS previous_designation VARCHAR(150);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS skills JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS preferred_department_id UUID REFERENCES departments(id);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS expected_salary NUMERIC(12,2);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS notice_period VARCHAR(100);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS notice_period_days INTEGER;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS availability VARCHAR(100);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(150);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(30);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS languages JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS shift_willingness VARCHAR(100);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS relocation_willing BOOLEAN;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS consent_data_processing BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS consent_documents BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'active';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS source VARCHAR(50) NOT NULL DEFAULT 'direct';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS current_stage VARCHAR(40);

-- interviews extensions (application_id FK added in 003, after applications exists)
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id);
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS interviewer_id UUID REFERENCES users(id);
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS mode VARCHAR(30) NOT NULL DEFAULT 'in_person';
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS location VARCHAR(250);
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- interview_rounds extensions
ALTER TABLE interview_rounds ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE interview_rounds ADD COLUMN IF NOT EXISTS interviewer_id UUID REFERENCES users(id);
ALTER TABLE interview_rounds ADD COLUMN IF NOT EXISTS mode VARCHAR(30);
ALTER TABLE interview_rounds ADD COLUMN IF NOT EXISTS location VARCHAR(250);
ALTER TABLE interview_rounds ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- questions extensions
ALTER TABLE questions ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS job_role_id UUID REFERENCES job_roles(id);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES question_categories(id);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS category VARCHAR(100);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS response_type VARCHAR(20) NOT NULL DEFAULT 'text';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS options JSONB;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS correct_option TEXT;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS reference_concepts JSONB;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS language VARCHAR(30) NOT NULL DEFAULT 'en';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS experience_level VARCHAR(50);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- candidate_answers / answer_evaluations extensions
ALTER TABLE candidate_answers ADD COLUMN IF NOT EXISTS selected_option TEXT;
ALTER TABLE candidate_answers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE answer_evaluations ADD COLUMN IF NOT EXISTS dimensions JSONB;
