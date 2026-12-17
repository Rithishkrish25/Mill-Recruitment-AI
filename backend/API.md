# Mill Recruitment AI — Backend API Contract

Base URL: `http://localhost:5000` (dev) — frontend should read it from its own env
(e.g. `VITE_API_URL`). All responses are JSON unless a file download is noted.

## Conventions
- Success: `{ "success": true, "data": ... }`
- Lists: `{ "success": true, "data": [...], "total": N, "page": 1, "pageSize": 50 }`
  (query params `page`, `pageSize` max 200)
- Error: `{ "success": false, "message": "..." }` with HTTP 400/401/403/404/409/429/500.
  Duplicate candidate/application errors (409) include `existingCandidateId` /
  `existingCandidateCode` or `existingApplicationId`.
- Auth: `Authorization: Bearer <JWT>` from login/register. Token expiry default 24h.
- IDs are UUIDs. Dates are ISO strings. Request bodies accept camelCase
  (snake_case also accepted for most legacy fields).
- Candidate photos/documents are **not** public static files anymore.
  Fetch them with the auth header from the endpoints below (blob URL in frontend).

## Roles
`super_admin`, `hr_admin`, `hr_executive`, `department_manager`, `interviewer`, `candidate`.
Scoping: candidate = own data only; department_manager = own department;
interviewer = assigned interviews; HR roles = all. Permission map in `src/lib/auth.ts`.

## Auth — `/api/auth`
| Method | Path | Access | Body / notes |
|---|---|---|---|
| POST | `/register` | public | `{name,email,password,phone?,consentDataProcessing?}` → `{user,candidateId,token}`; links existing candidate by phone/email |
| POST | `/login` | public | `{email,password}` → `{user,token}` |
| GET | `/me` | auth | `{user, candidate}` |
| POST | `/forgot-password` | public | `{email}` → generic message; `meta.emailSent`, `meta.smtpConfigured`; `meta.resetToken` only in non-production |
| POST | `/reset-password` | public | `{token,password}` |
| POST | `/logout` | auth | stateless ack |

## Users — `/api/users` (super_admin; hr_admin read-only, excludes super_admin)
`GET /` (search, role, pagination), `GET /:id`, `POST /` `{name,email,password,role,departmentId?,candidateId?,phone?}`,
`PATCH /:id`, `DELETE /:id` (deactivate; `?hard=true` hard delete).

## Departments — `/api/departments`
`GET /` public active list (+counts), `GET /:id`, `GET /:id/hiring-progress` (staff),
`POST /` HR, `PATCH /:id` HR, `PATCH /:id/disable` HR,
`PATCH /:id/manager` `{managerId}` super/hr_admin, `DELETE /:id` soft-disable.
Legacy `/api/domains` GET/POST still works (mirrors departments).

## Job roles — `/api/job-roles`
`GET /` public (`?departmentId&search`), `GET /:id`, `POST /` HR
`{name,description?,departmentId?,code?,level?}`, `PATCH|PUT /:id`, `DELETE /:id` soft.

## Vacancies — `/api/vacancies`
`GET /` public = published only; staff may pass `?status&departmentId&jobRoleId&search`.
`GET /:id` (public only if published), `GET /:id/applications` staff,
`GET /hiring-progress` staff per-department,
`POST /` HR `{title,departmentId,jobRoleId,openings,location,shift,employmentType,experienceMin/Max,salaryMin/Max,qualification,skills[],description,responsibilities,requirements,closingDate,status}`,
`PATCH|PUT /:id`, `PATCH /:id/status` `{status: draft|published|closed|on_hold}`, `DELETE /:id` = close.

## Candidates — `/api/candidates` (auth; role-scoped)
- `GET /?search&departmentId&status&stage&source&sort=created_at|full_name|experience_years&order&page&pageSize`
- `POST /` HR — full profile fields (see below); duplicate phone/email → 409.
- `GET /:id`, `PUT|PATCH /:id` (candidate may edit own profile, not status/source)
- `GET /:id/timeline` → `{statusHistory, applications, interviews, documents, onboarding}`
- `GET /:id/round-one` legacy Round 1 answers
- `POST /:id/photo` multipart field `photo` (image, ≤ MAX_UPLOAD_MB)
- `GET /:id/photo` auth-checked image download
- `POST /:id/documents` multipart field `file` + `documentType` + **`consentGiven=true` required**;
  PDF/JPG/PNG/DOC/DOCX only. `GET /:id/documents`,
  `GET /:id/documents/:docId/download`, `DELETE /:id/documents/:docId`
- `POST /import/preview`, `POST /import/commit` (HR) — CSV via multipart `file`,
  JSON `{csv:"..."}`, or `text/csv` body. Headers: `full_name,phone,email,district,state,
  education,qualification,experience_years,previous_company,previous_designation,
  expected_salary,notice_period,availability,skills,languages,address,age,gender`.
  Response: counts + `valid/duplicates/invalid` row reports; commit also returns `importJob`.
- `GET /export?format=csv|xlsx` HR only (audit-logged), same filters as list.

Candidate profile fields: `fullName, age, gender, bloodGroup, phone, email, address,
education, qualification, experienceYears, previousCompany, previousDesignation,
candidateLevel, dob, district, state, pinCode, skills[], preferredDepartmentId,
expectedSalary, noticePeriod, noticePeriodDays, availability, emergencyContactName,
emergencyContactPhone, languages[], shiftWillingness, relocationWilling,
consentDataProcessing, consentDocuments, status, source`.

## Applications — `/api/applications`
Stages (14): `applied, application_review, shortlisted, round1_pending, round1_completed,
round2_pending, round2_completed, hr_review, selected, rejected, on_hold,
offer_released, offer_accepted, joined`.
- `POST /apply` public or candidate: `{vacancyId, candidate:{...profile}}` (flat fields also ok).
  Creates/links candidate; duplicate application → 409.
- `POST /` HR: `{candidateId, vacancyId?...}`
- `GET /?stage&departmentId&vacancyId&candidateId&source&search` role-scoped, paginated
- `GET /pipeline?departmentId&vacancyId` → `{stages, counts, total}`
- `GET /:id` → application + `history` + `interviews`
- `PATCH /:id/stage` staff `{stage, note?}` → history + notifications

## Interviews — `/api/interviews` (auth; role-scoped)
- `GET /?status&candidateId&departmentId&applicationId&interviewerId&from&to&search`
- `GET /:id`, `GET /:id/rounds`, `GET /:id/summary`, `GET /:id/answers`, `GET /:id/evaluation`
- `POST /` and `POST /schedule`: legacy `{candidate_id, job_role_id, domain_id}` **or**
  `{candidateId, applicationId?, departmentId?, jobRoleId?, scheduledAt?, interviewerId?, mode?, location?, notes?}`.
  Creates Round 1 + Round 2; returns interview + `rounds`.
- `PATCH /:id/status` legacy, `PATCH /:id/reschedule {scheduledAt,mode?,location?}`,
  `PATCH /:id/cancel`, `POST /:id/assign-interviewer {interviewerId, roundId?}`,
  `PATCH /rounds/:roundId/status` legacy.
- Legacy `/api/interview-rounds` (`GET /interview/:id`, `POST /`, `PATCH /:id/start|complete`),
  `/api/candidate-answers` (`GET /round/:roundId`, `POST /`),
  `/api/evaluations` (`GET /answer/:answerId`, `POST /` manual, `POST /round/:roundId` run engine).

## Round 1 — `/api/round-one` (basic information; preserved flow)
- `GET /questions`, `GET /questions/:order` public
- `POST /answers` auth `{candidateId,interviewId,roundId,questionId,answerText,normalizedValue?,answerMode?}`
  → never auto-completes; returns `progress`
- `GET /answers/:roundId` auth
- `POST /confirm` auth `{candidateId,interviewId,roundId}` → completes Round 1, syncs
  candidate fields, moves application to `round1_completed`, returns `nextRound`

## Round 2 — `/api/round-two` (technical)
- `POST /start` `{applicationId?|interviewId?, departmentId?, jobRoleId?, difficulty?, count?=6}`
  → `{interviewId, roundId, difficulty, questions[]}` (questions sanitized: no reference
  answers/concepts/correct option; MCQ options are `{text}` only)
- `POST /answers` `{roundId, questionId, answerText?|transcript?|selectedOption?, answerMode?}`
- `POST /submit` `{roundId}` → `{evaluation, perAnswer[], method}`; completes round+interview,
  stage → `round2_completed`, notifies HR. `method`: `rubric` | `llm` | `rubric_fallback`.
- `GET /result/:roundId` → `{evaluation, perAnswer[]}`
- Evaluation fields: `overall_score, technical_score, relevance_score, understanding_score,
  practical_score, problem_solving_score, communication_score, strengths, gaps,
  follow_up_questions, summary, reasoning, recommendation`
  (`recommended|consider|not_recommended` — recommendation only, HR decides).

## Questions — `/api/questions` (auth; candidate sees sanitized)
`question_type` = legacy scope `BASIC|DOMAIN`; `response_type` = format `mcq|text|voice`
(API accepts `questionType` as either, plus `responseType`).
- `GET /?departmentId&jobRoleId&domainId&categoryId&category&difficulty&responseType&questionType&search`
- `GET /categories`, `POST /categories` HR
- `GET /export` CSV (staff), `POST /import` HR CSV (columns: `question_text,department,
  difficulty,category,response_type,reference_answer,reference_concepts,correct_option,
  options` pipe-separated, `max_marks,language`)
- `GET /:id`, `POST /` HR `{questionText, departmentId/domainId, jobRoleId?, categoryId?,
  category?, responseType?, options?[{text,correct}], correctOption?, referenceAnswer?,
  referenceConcepts?[], difficulty?, language?, experienceLevel?, maxMarks?}`,
  `PUT|PATCH /:id`, `PATCH /:id/status {isActive}`, `PATCH /:id/archive`, `DELETE /:id` archive.

## Dashboard — `/api/dashboard` (HR + department_manager scoped)
- `GET /overview?from&to&departmentId&vacancyId` → `{totals{...}, charts{
  applicationsOverTime[], monthlyTrend[], departmentWise[], vacancyWise[],
  interviewCompletionRate, funnelByStage[], statusDistribution[], stageDistribution[]}, filters}`
- `GET /stats` legacy keys (`totalCandidates,totalInterviews,activeQuestions,activeDomains`)
  + overview totals.

## Reports — `/api/reports/:type?format=json|csv|xlsx&from&to&departmentId` (HR + manager)
Types: `candidates, departments, vacancies, interview-performance, selected, rejected,
pending-interviews, sources, monthly-hiring`. JSON → `{data,total,reportType}`.

## Notifications — `/api/notifications`
`GET /?unreadOnly=true` → `{data,total,unreadCount,...}`, `PATCH /:id/read`, `PATCH /read-all`.
Created on application, stage change, interview schedule/reschedule/cancel/assign,
Round 1/2 completion, onboarding start.

## Onboarding — `/api/onboarding`
`GET /?status&departmentId&candidateId`, `GET /:id`,
`POST /` HR `{applicationId}` or `{candidateId,departmentId?,jobRoleId?,joiningDate?}`
(default checklist created), `PATCH /:id {status,joiningDate,notes,checklist}`,
`PATCH /:id/checklist/:key {done}`, `DELETE /:id` = dropped.
Statuses: `pending, in_progress, documents_pending, ready_to_join, joined, dropped`.

## Audit + AI + health
- `GET /api/audit-logs?action&entity&userId&entityId&from&to` super_admin/hr_admin
- `GET /api/ai/status` → `{configured, provider, model, evaluationMethod, emailConfigured}`
  (`configured:false` = rubric evaluator; no AI is claimed without env keys)
- `GET /api/health`
