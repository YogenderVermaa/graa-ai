# Graa AI — NestJS MVC Backend

Standalone backend built with **NestJS** following an explicit **MVC** architecture:

- **Models** (`*.model.ts`) — Prisma / PostgreSQL data-access layer
- **Services** (`*.service.ts`) — business logic & orchestration
- **Controllers** (`*.controller.ts`) — HTTP routing, validation, JWT/OTP/Role guards
- **Views / Presenters** (`*.view.ts`) — response shaping & secret stripping
- **DTOs** (`dto/*.dto.ts`) — request validation schemas

## Key Endpoints

Swagger UI is available at `http://localhost:4000/docs`.

- `GET /api/health` — DB & Python embedding microservice health
- `POST /api/register` / `POST /api/auth/register` — create account
- `POST /api/auth/otp/send` — email 6-digit OTP (credentials or Google Bearer JWT)
- `POST /api/auth/login` — email + password + OTP → NestJS JWT
- `POST /api/auth/google` — internal Google OAuth exchange (`X-Internal-Auth-Secret`)
- `POST /api/auth/otp/verify` — verify OTP and upgrade JWT (`otpVerified: true`)
- `GET /api/auth/me` — current authenticated user
- `GET/PATCH /api/profile` — learner profile & language lock
- `GET/POST /api/goals`, `GET/PATCH/DELETE /api/goals/:id`
- `POST /api/roadmap` — AI roadmap draft generation
- `GET/PATCH /api/goals/:id/day/:day` — cached day lesson + completion toggle
- `GET /api/goals/:id/day/:day/page-data` — gating + quiz state for SSR page
- `POST /api/goals/:id/day/:day/video` — dual-language YouTube re-verification
- `GET/POST /api/goals/:id/day/:day/quiz` — day quiz generation & grading
- `GET/POST /api/goals/:id/day/:day/practice` — gated practice & AI evaluation
- `GET /api/goals/:id/evaluation` — goal mastery & evaluation report
- `GET /api/performance` — cross-goal performance analytics
- `POST /api/chat` — streaming RAG mentor chat (queries Python embedding microservice + pgvector)
- `POST /api/curriculum/parse` — PDF/DOCX/image curriculum upload & atomic goal creation
- `PATCH /api/milestones/:id` — milestone status update + adaptive feedback
- `GET/POST /api/roadmap-requests` — roadmap unlock request status & submission
- `GET/PATCH /api/digital/icfai/admin/roadmap-requests` — admin approval console (`ADMIN` role)
- `POST /api/run` — code execution sandbox (Paiza.io or self-hosted Piston)

## Local Setup

```bash
cd backend
npm install
copy .env.example .env
npx prisma generate
npx prisma db push
npm run start:dev
```
