# Mill Recruitment AI

Automated hiring for manufacturing — a recruitment platform built for mill and
manufacturing environments, with Tamil voice support for regional accessibility.

**Live demo:** https://mill-recruitment-ai.vercel.app

## What it does

- Candidate registration and management
- Structured interview rounds with evaluation
- Question management and an admin dashboard
- Tamil text-to-speech that reads interview questions aloud, with spoken-answer capture

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, React Router
- **Backend:** Node.js, Express.js, TypeScript
- **Database:** PostgreSQL
- **Voice:** Tamil TTS service (`tamil-tts/`)

## Project structure

```text
frontend/    React + Vite client
backend/     Express API and PostgreSQL access
tamil-tts/   Tamil text-to-speech service and generated audio
```

## Getting started

Prerequisites: Node.js 20+ and PostgreSQL.

```bash
# Backend
cd backend
npm install
npm run db:init   # initialise the database schema
npm run dev

# Frontend (in a second terminal)
cd frontend
npm install
npm run dev
```

Configure the backend database connection through environment variables before
running `db:init`. Never commit real candidate data or credentials.

## Author

Built by [Rithish Krishna A](https://github.com/Rithishkrish25) — Full Stack & AI Engineer.
