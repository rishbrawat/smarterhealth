# SmarterHealth

SmarterHealth is a full-stack healthcare operations and hospital HRMS practice application built with a **.NET 10** Clean Architecture backend and a **React 19 + TypeScript** frontend.

> [!NOTE]
> **Practice / Demo Project:** SmarterHealth is designed as a learning and mentor-demo project. Self-registration intentionally allows choosing any role (`Admin`, `Doctor`, `Patient`, or `FrontDesk`) so reviewers can easily walk through every portal and workflow without manual database seeding.

## Key Features

- **Front Desk Dashboard (`/dashboard`):** KPI ledger band, registration volume trends, and recent intake/pre-authorization activity.
- **AI & Manual Patient Registration (`/registration`):** Register patients manually or extract structured intake fields from pasted text/documents via the **Gemini API**.
- **Patient Demographics (`/demographics`):** Searchable directory with a detailed dossier drawer and demographics updates.
- **Pre-Authorization Queue (`/pre-authorization`):** Submit, track, and adjudicate insurance pre-authorization requests.
- **Doctor Overview (`/doctor`):** Clinical view of patient records and pre-authorization statuses.
- **Patient Portal (`/patient-portal`):** Self-service view for patients to inspect their registered profile and coverage details.
- **Admin Users (`/admin/users`):** Administrative oversight of registered user accounts and roles.
- **HRMS Suite (`/hrms`):** Staff directory, daily attendance tracking, leave request approvals, monthly US payroll workflow (draft → locked → approved → paid) with amounts in **USD (`$`)** covering Base Pay, Housing / Benefits Allowance, Differential / Stipend, Social Security (6.2%), Medicare (1.45%), State / Benefits deduction, Federal income tax ($15,000 standard deduction), and Unpaid Leave, plus AI-assisted HRMS helpers.
- **Scopilot (`/scopilot` & global drawer):** Role-scoped AI operations copilot available as a full workspace at `/scopilot` (accessible to `FrontDesk`, `Admin`, `Doctor`, and `Patient`) and as a slide-out `GlobalAiCopilot` drawer (`Cmd/Ctrl + J`) on other routes. Includes conversation history, persistent memories, slash commands, approval-gated action proposals with audit logging, CSV/report exports, and USD (`$`) currency alignment across HRMS payroll, employee compensation, and pre-authorization costs (with Scopilot safety guardrails blocking both salary increases and decreases).

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | .NET 10, ASP.NET Core Web API, EF Core 10, MediatR (CQRS), FluentValidation, JWT Auth |
| **Database** | Microsoft SQL Server |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, React Router 7, React Hook Form + Yup, Lucide Icons, Sonner |
| **AI** | Google Gemini API via unified `IGeminiKeyProvider` (`gemini-3.8-flash` with fallback chain configurable via `Gemini:Model` / `Gemini:FallbackModels`) |
| **Testing** | xUnit (`backend/tests/SmarterHealth.Tests`) & Node built-in test runner (`src/tests/*.test.mjs`) |

## Project Structure

```text
smarterhealth/
├── backend/
│   ├── SmarterHealth.sln
│   ├── src/
│   │   ├── SmarterHealth.Domain/          # Entities, value objects, enums, domain events, Result pattern
│   │   ├── SmarterHealth.Application/     # MediatR commands/queries, validators, DTOs, abstractions (incl. IGeminiKeyProvider)
│   │   ├── SmarterHealth.Infrastructure/  # EF Core persistence, DevelopmentDatabaseInitializer, JWT/security, GeminiKeyProvider
│   │   └── SmarterHealth.Api/             # REST controllers, Scopilot services, rate limiting, Swagger (Dev only)
│   └── tests/
│       └── SmarterHealth.Tests/           # xUnit unit tests (HRMS, Scopilot, DI & rate limits, GeminiKeyProvider)
├── database/
│   ├── schema.sql                         # Core healthcare tables (run 1st)
│   ├── hrms_tables.sql                    # HRMS tables (run 2nd)
│   ├── copilot_tables.sql                 # Scopilot conversations, messages, action audits & memories (run 3rd)
│   └── seed.sql                           # Optional sample seed data
├── SECURITY.md                            # Secret hygiene & hardening checklist
└── src/                                   # React + TypeScript + Vite frontend
    ├── app/                               # App entry, routing, global styles
    ├── features/                          # auth, dashboard, registration, demographics, preauth, roles, hrms, ai (Scopilot), layout
    ├── shared/                            # API client, routes, theme, UI primitives, types, validation, CSV utilities
    └── tests/                             # Node test suite (*.test.mjs)
```

## AI Streaming, Retrieval & Rate Limits

- **Honest SSE Streaming Modes:** Plain-Markdown Scopilot turns stream live token deltas from Gemini (`streamMode: "live"`). Structured JSON turns (charts, tables, slides, and action proposals) use chunked replay after completion (`streamMode: "structured"`), and slash/restriction/fallback turns emit deterministic responses.
- **Weighted Lexical SQL Retrieval:** Scopilot grounds answers using query-aware weighted lexical SQL retrieval (exact/whole-word matching, mild rarity weighting, and stopword filtering) scoped to the signed-in user's role — no embeddings or vector database are used.
- **USD (`$`) Currency Alignment:** Employee salaries, HRMS US payroll figures, pre-authorization estimates/costs, and exported tables consistently use **USD (`$`)**. Scopilot parses `$`, `USD`, and commas (rejecting non-USD currency tokens), enforces USD safety caps (`$250,000`/month on Scopilot employee creation), and blocks both salary increases and decreases through Scopilot.
- **Endpoint Rate Limits:**
  - Global limiter: **180 req/min** per IP (fixed window)
  - `auth`: **20 req/min** per IP (fixed window)
  - `ai-extract`: **15 req/min** per user/IP (sliding window, 3 segments)
  - `copilot-actions`: **20 req/min** per user ID/IP (sliding window, 2 segments) on `execute`, `execute-batch`, `proposals/cancel`, and `proposals/cancel-batch`
  - `copilot-export`: **10 req/min** per user ID/IP (sliding window, 2 segments) on `export-report` and `export-bulk`

## Local Setup

### 1. Start SQL Server (Docker)

Start a SQL Server container listening on port `1433` (or point to an existing SQL Server instance):

```bash
docker run -e "ACCEPT_EULA=Y" -e "MSSQL_SA_PASSWORD=YourStrong!Password" \
  -p 1433:1433 --name sqlserver -d mcr.microsoft.com/mssql/server:2022-latest
```

Apply the SQL scripts in `database/` in order when initializing a database from scratch:
1. `database/schema.sql`
2. `database/hrms_tables.sql`
3. `database/copilot_tables.sql`
4. `database/seed.sql` (optional sample data)

In `Development`, the API also runs `DevelopmentDatabaseInitializer.InitializeAsync` on startup to idempotently create core, HRMS, and Scopilot tables.

### 2. Configure App Settings & Secrets

Copy `backend/src/SmarterHealth.Api/appsettings.example.json` (or `appsettings.Development.example.json`) to its gitignored counterpart without real credentials, and store secrets in **`dotnet user-secrets`** or environment variables (see [SECURITY.md](SECURITY.md) for full details).

`<UserSecretsId>` is already configured in `backend/src/SmarterHealth.Api/SmarterHealth.Api.csproj`:

```bash
cd backend/src/SmarterHealth.Api
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Server=localhost,1433;Database=SmarterHealthDB;User Id=sa;Password=<STRONG_PASSWORD>;Encrypt=True;TrustServerCertificate=True;"
dotnet user-secrets set "Jwt:SigningKey" "<RANDOM_SECRET_AT_LEAST_32_CHARS>"
dotnet user-secrets set "Gemini:ApiKeys:0" "<YOUR_GEMINI_API_KEY>"
```

Gemini API keys are resolved across Intake AI, Scopilot, and HRMS AI by **`IGeminiKeyProvider`** (`GeminiKeyProvider`) in priority order (deduplicated):
1. `Gemini:ApiKeys` array (`Gemini__ApiKeys__0`, `Gemini__ApiKeys__1`, ...)
2. `GEMINI_API_KEYS` (comma-separated environment variable)
3. `Gemini:ApiKey`
4. `GEMINI_API_KEY` (single-key environment variable)

The model fallback chain defaults to `gemini-3.8-flash`, `gemini-3.5-flash-lite`, and `gemini-3.1-flash-lite`, overridable via `Gemini:Model` and `Gemini:FallbackModels`.

### 3. Run the Backend API

From the repository root:

```bash
dotnet run --project backend/src/SmarterHealth.Api
```

The API listens on `http://localhost:14503` (and `https://localhost:14502`) with Swagger UI available at `/swagger` in Development only.

### 4. Run the Frontend

In a separate terminal:

```bash
cd src
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173` by default.

## Testing & Verification

Run the .NET xUnit test suite from the repository root:

```bash
dotnet test backend/tests/SmarterHealth.Tests/SmarterHealth.Tests.csproj
```

Run frontend lint checks (TypeScript + custom rules) and the Node test suite from `src/`:

```bash
cd src
npm run lint
npm test
npm run build
```
