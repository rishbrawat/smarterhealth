# Security Checklist & Remediation Guide

This checklist covers immediate secret-hygiene actions and configuration hardening for SmarterHealth.

## 1. Untrack `appsettings.Development.json` from Git

`backend/src/SmarterHealth.Api/appsettings.Development.json` is listed in `.gitignore` and has now been **untracked from the Git index** via `git rm --cached` (while keeping the local file intact on disk; `git ls-files '*appsettings*'` now lists only the `.example.json` templates).

- Stage/commit the index removal when you are ready (`git commit -m "chore: stop tracking appsettings.Development.json"`).
- `backend/src/SmarterHealth.Api/appsettings.json` is already untracked (removed in `06d2d0e`) and ignored by `.gitignore`.
- Keep only `appsettings.example.json` and `appsettings.Development.example.json` tracked in Git.
- **Manual follow-up still required:** the historical SQL `sa` password introduced in commit `b7d0dcc` (on `origin/main`, modified in `3695f36`) still exists in Git history. If the repository is public or shared with anyone who should not have historical credentials, coordinate a history purge separately (`git filter-repo` + force-push). Rotating the credentials below is mandatory regardless.

## 2. Rotate the Local SQL `sa` Password

The SQL `sa` password in `appsettings.Development.json` was committed to Git history (`b7d0dcc` on `origin/main`). This remains a **manual user action**:

- [ ] Change the `sa` password in your local SQL Server container/instance (and consider creating a least-privilege app login instead of using `sa`).
- [ ] Update your local connection string in `dotnet user-secrets` (see Section 4), not in a tracked file.
- [ ] Outside Development, use `Encrypt=True;TrustServerCertificate=False;` with a valid TLS certificate. `Program.cs` logs a startup warning outside Development if `TrustServerCertificate=True` or `Encrypt=False` is configured.

## 3. Rotate All Exposed Gemini API Keys

Any Gemini API keys stored in local `backend/src/SmarterHealth.Api/appsettings.json` (or pasted into chat sessions) should be treated as compromised. This remains a **manual user action**:

- [ ] Revoke/delete all old keys in Google AI Studio / Google Cloud Console.
- [ ] Issue replacement key(s) with minimal API scope (Generative Language API only) and appropriate quota/billing caps.
- [ ] Store replacement keys only in `dotnet user-secrets` or environment variables — never in `appsettings*.json` or chat prompts.

## 4. Configure `dotnet user-secrets` and Environment Variables

`<UserSecretsId>` is **already configured** in `backend/src/SmarterHealth.Api/SmarterHealth.Api.csproj`, so you do not need to run `dotnet user-secrets init`. Set local secrets directly:

```bash
cd backend/src/SmarterHealth.Api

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
- `Jwt__SigningKey`: Strong random key (minimum 32 characters; the known Development fallback key is rejected outside Development).
- `Cors__AllowedOrigins__0`, `Cors__AllowedOrigins__1`, ...: Explicit HTTPS origin URLs (wildcards `*` are rejected because `AllowCredentials` is enabled).
- `AllowedHosts`: Restrict to your API domain(s) instead of `*`.
- `GEMINI_API_KEYS`: Comma-separated list of Gemini API keys (fully supported via `IGeminiKeyProvider` / `GeminiKeyProvider`, see Section 5). You may also use indexed `Gemini__ApiKeys__0`, `Gemini__ApiKeys__1`, ..., `Gemini__ApiKey`, or `GEMINI_API_KEY`.

## 5. Unified Gemini API Key & Model-Chain Loading

Gemini API key and fallback model-chain resolution is now unified through `IGeminiKeyProvider` (`SmarterHealth.Application.Abstractions.IGeminiKeyProvider`) implemented by `GeminiKeyProvider` (`SmarterHealth.Infrastructure.AI.GeminiKeyProvider`), registered as a singleton in DI:

- **API key resolution order (trimmed, non-empty, deduplicated):**
  1. `Gemini:ApiKeys` configuration array (`Gemini__ApiKeys__0`, `Gemini__ApiKeys__1`, ...)
  2. `GEMINI_API_KEYS` comma-separated environment variable / configuration value
  3. `Gemini:ApiKey` configuration value
  4. `GEMINI_API_KEY` environment variable
- **Consumers using `IGeminiKeyProvider`:**
  - **Intake AI:** `GeminiPatientIntakeService`
  - **Scopilot:** `CopilotGeminiClient`
  - **HRMS AI:** `HrmsAiController` (fixes prior local-fallback behavior when only `Gemini:ApiKeys` or `GEMINI_API_KEYS` was configured)
- **Manual cleanup remaining:** remove any populated `Gemini:ApiKeys` array from local `backend/src/SmarterHealth.Api/appsettings.json` once moved into `dotnet user-secrets` or `GEMINI_API_KEYS`.

## 6. Hardening Applied in `Program.cs` and Controllers

- **Endpoint rate limiting (`AddRateLimiter`):**
  - Global limiter: fixed window, 180 permits/min per remote IP (`QueueLimit = 0`).
  - `auth`: fixed window, 20 permits/min per remote IP (`QueueLimit = 0`).
  - `ai-extract`: sliding window, 15 permits/min (3 segments, `QueueLimit = 0`) partitioned by user name/remote IP.
  - `copilot-actions` on `CopilotActionsController` (`execute`, `execute-batch`, `proposals/cancel`, `proposals/cancel-batch`): sliding window, 20 permits/min (2 segments, `QueueLimit = 0`), partitioned by user ID claim (`sub` / `NameIdentifier`), falling back to `User.Identity?.Name` and remote IP.
  - `copilot-export` on `CopilotActionsController` (`export-report`, `export-bulk`): sliding window, 10 permits/min (2 segments, `QueueLimit = 0`), using the same partition key.
- CORS restricted from `AllowAnyHeader()` / `AllowAnyMethod()` to explicit headers (`Authorization`, `Content-Type`, `Accept`, `X-Requested-With`), methods (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`), exposed download headers (`Content-Disposition`, `X-Export-Row-Count`, plus export checksum/audit headers when enabled), and wildcard `*` origin rejection. Missing `Cors:AllowedOrigins` fails fast outside Development.
- JWT Development fallback key is synchronized into `builder.Configuration["Jwt:SigningKey"]` so `JwtTokenGenerator` matches validation in Development, and is explicitly **rejected** outside Development. `RequireHttpsMetadata` is enabled outside Development.
- Swagger (`AddEndpointsApiExplorer`, `AddSwaggerGen`, `UseSwagger`, `UseSwaggerUI`) is gated to Development only.
- Kestrel `Server` response header disabled (`AddServerHeader = false`).
- Serilog suppresses `System.Net.Http.HttpClient` info logs (`Warning` floor) and runs console output through a redacting formatter covering Google/Gemini API keys, SQL `Password`/`Pwd`, `Bearer` tokens, `x-goog-api-key`, and `SigningKey` values.
- Startup warnings added outside Development for `TrustServerCertificate=True` / `Encrypt=False` and wildcard `AllowedHosts`.
