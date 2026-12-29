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
- **HRMS Suite (`/hrms`):** Staff directory, daily attendance tracking, leave request approvals, monthly payroll workflow (draft → locked → approved → paid) with amounts in **INR (`₹`)**, and AI-assisted HRMS helpers.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | .NET 10, ASP.NET Core Web API, EF Core 10, MediatR (CQRS), FluentValidation, JWT Auth |
| **Database** | Microsoft SQL Server |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, React Router 7, React Hook Form + Yup, Lucide Icons, Sonner |
| **AI** | Google Gemini API (`gemini-2.5-flash` configurable) |
| **Testing** | xUnit (`backend/tests/SmarterHealth.Tests`) |

## Project Structure

```text
smarterhealth/
├── backend/
│   ├── SmarterHealth.sln
│   ├── src/
│   │   ├── SmarterHealth.Domain/          # Entities, value objects, enums, domain events, Result pattern
│   │   ├── SmarterHealth.Application/     # MediatR commands/queries, validators, DTOs, abstractions
│   │   ├── SmarterHealth.Infrastructure/  # EF Core persistence, JWT/password security, Gemini AI client
│   │   └── SmarterHealth.Api/             # REST controllers, DI wiring, middleware, Swagger
│   └── tests/
│       └── SmarterHealth.Tests/           # xUnit unit tests (HRMS domain & validators)
├── database/
│   ├── schema.sql                         # Core healthcare tables
│   ├── hrms_tables.sql                    # HRMS tables
│   └── seed.sql                           # Sample seed data
└── src/                                   # React + TypeScript + Vite frontend
    ├── app/                               # App entry, routing, global styles
    ├── features/                          # auth, dashboard, registration, demographics, preauth, roles, hrms, layout
    └── shared/                            # API client, routes, theme, UI primitives, types, validation
```

## Local Setup

### 1. Start SQL Server (Docker)

Start a SQL Server container listening on port `1433` (or point to an existing SQL Server instance):

```bash
docker run -e "ACCEPT_EULA=Y" -e "MSSQL_SA_PASSWORD=YourStrong!Password" \
  -p 1433:1433 --name sqlserver -d mcr.microsoft.com/mssql/server:2022-latest
```

Apply the SQL scripts in `database/` (`schema.sql`, `hrms_tables.sql`, and optionally `seed.sql`) against your `SmarterHealthDB` database if initializing from scratch.

### 2. Configure App Settings

Configure `backend/src/SmarterHealth.Api/appsettings.json` (or override locally in `appsettings.Development.json`) with the following keys:

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Server=localhost,1433;Database=SmarterHealthDB;User Id=sa;Password=YourStrong!Password;TrustServerCertificate=True;"
  },
  "Jwt": {
    "Issuer": "SmarterHealth.Api",
    "Audience": "SmarterHealth.Client",
    "SigningKey": "REPLACE_WITH_A_LONG_RANDOM_SECRET_KEY",
    "ExpirationMinutes": 30,
    "RefreshTokenExpirationDays": 7
  },
  "Gemini": {
    "ApiKey": "YOUR_GEMINI_API_KEY",
    "Model": "gemini-2.5-flash"
  },
  "Cors": {
    "AllowedOrigins": [
      "http://localhost:3000",
      "http://localhost:5173"
    ]
  }
}
```

### 3. Run the Backend API

From the repository root:

```bash
dotnet run --project backend/src/SmarterHealth.Api
```

The API listens on `http://localhost:14503` (and `https://localhost:14502`) with Swagger UI available at `/swagger` in Development.

### 4. Run the Frontend

In a separate terminal:

```bash
cd src
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173` by default.

## Running Unit Tests

Run the xUnit test suite from the repository root:

```bash
dotnet test backend/tests/SmarterHealth.Tests/SmarterHealth.Tests.csproj
```
