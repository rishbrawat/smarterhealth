# Security Checklist & Remediation Guide

This checklist covers immediate secret-hygiene actions and configuration hardening for SmarterHealth.

## 1. Untrack `appsettings.Development.json` from Git

`backend/src/SmarterHealth.Api/appsettings.Development.json` is listed in `.gitignore`, **but it is still tracked in the Git index** (introduced with a SQL `sa` password in commit `b7d0dcc`, which is on `origin/main`, and modified in `3695f36`). Adding a file to `.gitignore` does not untrack it.

Run (keeps your local file intact):

```bash
git rm --cached backend/src/SmarterHealth.Api/appsettings.Development.json
git commit -m "chore: stop tracking appsettings.Development.json"
```

- `backend/src/SmarterHealth.Api/appsettings.json` is already untracked (removed in `06d2d0e`) and ignored by `.gitignore`.
- Commit `appsettings.example.json` and `appsettings.Development.example.json` instead.
- If the repository is public or shared with anyone who should not have historical credentials, coordinate a history purge separately (`git filter-repo` + force-push). Rotating the credentials below is mandatory regardless.

## 2. Rotate the Local SQL `sa` Password

The SQL `sa` password in `appsettings.Development.json` was committed to Git history (`b7d0dcc` on `origin/main`).

- [ ] Change the `sa` password in your local SQL Server container/instance (and consider creating a least-privilege app login instead of using `sa`).
- [ ] Update your local connection string in `dotnet user-secrets` (see Section 4), not in a tracked file.
- [ ] Outside Development, use `Encrypt=True;TrustServerCertificate=False;` with a valid TLS certificate. `Program.cs` now logs a startup warning outside Development if `TrustServerCertificate=True` or `Encrypt=False` is configured.

## 3. Rotate All Exposed Gemini API Keys

The 5 Gemini API keys currently stored in local `backend/src/SmarterHealth.Api/appsettings.json` (and any keys pasted into chat sessions) should be treated as compromised.

- [ ] Revoke/delete all old keys in Google AI Studio / Google Cloud Console.
- [ ] Issue replacement key(s) with minimal API scope (Generative Language API only) and appropriate quota/billing caps.
- [ ] Store replacement keys only in `dotnet user-secrets` or environment variables — never in `appsettings*.json` or chat prompts.

## 4. Configure `dotnet user-secrets` and Environment Variables

`SmarterHealth.Api.csproj` does not currently have a `<UserSecretsId>`, so initialize it once before storing secrets:

```bash
cd backend/src/SmarterHealth.Api
dotnet user-secrets init

dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Server=localhost,1433;Database=SmarterHealthDB;User Id=sa;Password=<NEW_STRONG_PASSWORD>;Encrypt=True;TrustServerCertificate=True;"
dotnet user-secrets set "Jwt:SigningKey" "<RANDOM_SECRET_AT_LEAST_32_CHARS>"
dotnet user-secrets set "Gemini:ApiKeys:0" "<NEW_GEMINI_KEY_1>"
dotnet user-secrets set "Gemini:ApiKeys:1" "<NEW_GEMINI_KEY_2>"
```

Generate a strong JWT signing key:

```bash
openssl rand -base64 48
```

### Environment Variables (CI / Staging / Production)

- `ConnectionStrings__DefaultConnection`: Full SQL Server connection string (`Encrypt=True;TrustServerCertificate=False;`).
- `Jwt__SigningKey`: Strong random key (minimum 32 characters; the known Development fallback key is now rejected outside Development).
- `Cors__AllowedOrigins__0`, `Cors__AllowedOrigins__1`, ...: Explicit HTTPS origin URLs (wildcards `*` are rejected because `AllowCredentials` is enabled).
- `AllowedHosts`: Restrict to your API domain(s) instead of `*`.
- `GEMINI_API_KEYS`: Preferred single comma-separated environment variable once key loading is unified (see Section 5).
  - **Current code support today:** `GeminiPatientIntakeService` and `CopilotController` read `Gemini:ApiKeys` (env vars `Gemini__ApiKeys__0`, `Gemini__ApiKeys__1`, ...), `Gemini:ApiKey`, and `GEMINI_API_KEY` (singular). They do **not** yet parse a comma-separated `GEMINI_API_KEYS` variable.

## 5. Remove Duplicated Gemini `ApiKey` Loading

Gemini API key resolution is currently duplicated/inconsistent across three places:

- `backend/src/SmarterHealth.Infrastructure/AI/GeminiPatientIntakeService.cs` (`GetApiKeys()`, lines 157–178): reads `Gemini:ApiKeys`, `Gemini:ApiKey`, and `GEMINI_API_KEY`.
- `backend/src/SmarterHealth.Api/Controllers/CopilotController.cs` (`GetApiKeys()`, lines 2044–2065): duplicates the same logic.
- `backend/src/SmarterHealth.Api/Controllers/HrmsAiController.cs` (lines 158 and 228): reads **only** `Gemini:ApiKey` (ignores `Gemini:ApiKeys` and environment variables, so HRMS AI silently stays in local fallback mode when only `Gemini:ApiKeys` is set).

Recommended refactor:

- [ ] Extract a single shared `IGeminiKeyProvider` / `GeminiOptions` service in Infrastructure/Application that parses `GEMINI_API_KEYS` (comma-separated), `Gemini:ApiKeys`, `GEMINI_API_KEY`, and `Gemini:ApiKey` (in priority order, deduplicated).
- [ ] Inject it into `GeminiPatientIntakeService`, `CopilotController`, and `HrmsAiController` and delete the duplicated `GetApiKeys()` methods and standalone `configuration["Gemini:ApiKey"]` reads.
- [ ] Remove the populated `Gemini:ApiKeys` array from local `appsettings.json` once moved into `dotnet user-secrets` / `GEMINI_API_KEYS`.

## 6. Hardening Already Applied in `Program.cs`

- CORS restricted from `AllowAnyHeader()` / `AllowAnyMethod()` to explicit headers (`Authorization`, `Content-Type`, `Accept`, `X-Requested-With`), methods (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`), exposed download headers (`Content-Disposition`, `X-Export-Row-Count`), and wildcard `*` origin rejection. Missing `Cors:AllowedOrigins` now fails fast outside Development.
- JWT Development fallback key is synchronized into `builder.Configuration["Jwt:SigningKey"]` so `JwtTokenGenerator` matches validation in Development, and is explicitly **rejected** outside Development. `RequireHttpsMetadata` is enabled outside Development.
- Swagger (`AddEndpointsApiExplorer`, `AddSwaggerGen`, `UseSwagger`, `UseSwaggerUI`) is gated to Development only.
- Kestrel `Server` response header disabled (`AddServerHeader = false`).
- Serilog suppresses `System.Net.Http.HttpClient` info logs (`Warning` floor) and runs console output through a redacting formatter covering Google/Gemini API keys, SQL `Password`/`Pwd`, `Bearer` tokens, `x-goog-api-key`, and `SigningKey` values.
- Startup warnings added outside Development for `TrustServerCertificate=True` / `Encrypt=False` and wildcard `AllowedHosts`.
