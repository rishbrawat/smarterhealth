using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Serilog;
using Serilog.Events;
using Serilog.Formatting;
using Serilog.Formatting.Display;
using SmarterHealth.Api.Common;
using SmarterHealth.Application;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Infrastructure;
using SmarterHealth.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

builder.Host.UseSerilog((context, cfg) =>
    cfg.MinimumLevel.Override("System.Net.Http.HttpClient", LogEventLevel.Warning)
       .ReadFrom.Configuration(context.Configuration)
       .WriteTo.Console(new RedactingTextFormatter()));

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserService, CurrentUserService>();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddHealthChecks();

builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
});

builder.Services.Configure<BrotliCompressionProviderOptions>(options =>
    options.Level = CompressionLevel.Fastest);

builder.Services.Configure<GzipCompressionProviderOptions>(options =>
    options.Level = CompressionLevel.Optimal);

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, token) =>
    {
        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        await context.HttpContext.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = StatusCodes.Status429TooManyRequests,
            Title = "Too many requests.",
            Detail = "Rate limit exceeded. Please wait briefly before retrying."
        }, token);
    };

    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 180,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("auth", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("ai-extract", httpContext =>
        RateLimitPartition.GetSlidingWindowLimiter(
            partitionKey: httpContext.User.Identity?.Name ?? httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new SlidingWindowRateLimiterOptions
            {
                PermitLimit = 15,
                Window = TimeSpan.FromMinutes(1),
                SegmentsPerWindow = 3,
                QueueLimit = 0
            }));
});

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);

builder.Services.AddControllers();
if (builder.Environment.IsDevelopment())
{
    builder.Services.AddEndpointsApiExplorer();
    builder.Services.AddSwaggerGen(options =>
    {
        options.SwaggerDoc("v1", new OpenApiInfo
        {
            Title = "SmarterHealth API",
            Version = "v1",
            Description = ".NET 10 LTS Clean Architecture + MediatR CQRS + EF Core 10 (SQL Server)"
        });

        foreach (var xmlFile in Directory.GetFiles(AppContext.BaseDirectory, "SmarterHealth.*.xml"))
        {
            options.IncludeXmlComments(xmlFile, includeControllerXmlComments: true);
        }

        options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
        {
            Name = "Authorization",
            Type = SecuritySchemeType.Http,
            Scheme = "bearer",
            BearerFormat = "JWT",
            In = ParameterLocation.Header
        });
        options.AddSecurityRequirement(new OpenApiSecurityRequirement
        {
            {
                new OpenApiSecurityScheme
                {
                    Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" }
                },
                Array.Empty<string>()
            }
        });
    });
}

var configuredOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
var allowedOrigins = configuredOrigins
    .Where(static origin => !string.IsNullOrWhiteSpace(origin))
    .Select(static origin => origin.Trim().TrimEnd('/'))
    .Distinct(StringComparer.OrdinalIgnoreCase)
    .ToArray();

if (allowedOrigins.Any(static origin => origin == "*"))
{
    throw new InvalidOperationException(
        "Cors:AllowedOrigins cannot contain wildcard '*' when AllowCredentials is enabled.");
}

if (allowedOrigins.Length == 0)
{
    if (builder.Environment.IsDevelopment())
    {
        allowedOrigins = ["http://localhost:3000", "http://localhost:5173"];
    }
    else
    {
        throw new InvalidOperationException(
            "Configure Cors:AllowedOrigins with explicit origin URLs outside Development.");
    }
}

builder.Services.AddCors(options =>
{
    options.AddPolicy("SmarterHealthCors", policy =>
        policy.WithOrigins(allowedOrigins)
              .WithHeaders("Authorization", "Content-Type", "Accept", "X-Requested-With")
              .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
              .WithExposedHeaders("Content-Disposition", "X-Export-Row-Count")
              .AllowCredentials());
});

const string devFallbackSigningKey = "smarterhealth-development-only-signing-key-change-me-0123456789";
var signingKey = builder.Configuration["Jwt:SigningKey"];
var isDevFallbackKey = string.Equals(signingKey, devFallbackSigningKey, StringComparison.Ordinal);
if (string.IsNullOrWhiteSpace(signingKey) ||
    signingKey.Length < 32 ||
    (!builder.Environment.IsDevelopment() && isDevFallbackKey))
{
    if (builder.Environment.IsDevelopment())
    {
        // Local development fallback so the API can boot without user-secrets being set up.
        signingKey = devFallbackSigningKey;
        builder.Configuration["Jwt:SigningKey"] = signingKey;
        Console.Error.WriteLine(
            "WARNING: Jwt:SigningKey is not configured. Using the Development-only fallback signing key. " +
            "Set Jwt:SigningKey via `dotnet user-secrets` or environment variables.");
    }
    else
    {
        throw new InvalidOperationException(
            "Configure a strong non-default Jwt:SigningKey (minimum 32 characters) via environment variables or a secret store.");
    }
}

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.RequireHttpsMetadata = !builder.Environment.IsDevelopment();
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"] ?? "SmarterHealth.Api",
            ValidAudience = builder.Configuration["Jwt:Audience"] ?? "SmarterHealth.Client",
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
            ClockSkew = TimeSpan.FromMinutes(1)
        };
    });

builder.Services.AddAuthorization();

var app = builder.Build();

app.UseExceptionHandler();
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UseResponseCompression();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
else
{
    app.UseHsts();

    var connectionString = app.Configuration.GetConnectionString("DefaultConnection") ?? string.Empty;
    if (Regex.IsMatch(connectionString, @"\b(?:TrustServerCertificate\s*=\s*True|Encrypt\s*=\s*False)\b", RegexOptions.IgnoreCase))
    {
        app.Logger.LogWarning(
            "DefaultConnection disables SQL Server TLS certificate validation (TrustServerCertificate=True or Encrypt=False). " +
            "Set Encrypt=True;TrustServerCertificate=False with a valid certificate outside Development.");
    }

    var allowedHosts = app.Configuration["AllowedHosts"];
    if (string.IsNullOrWhiteSpace(allowedHosts) || allowedHosts.Trim() == "*")
    {
        app.Logger.LogWarning(
            "AllowedHosts is set to '*' or empty outside Development. Restrict AllowedHosts to your API hostname(s).");
    }
}

// The local SPA/dev client calls the API over plain HTTP, so only enforce the
// HTTPS redirect outside Development (otherwise every local request 307s and fails).
if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseCors("SmarterHealthCors");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<SmarterHealthDbContext>();
    await db.Database.EnsureCreatedAsync();

    await db.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID('dbo.HrmsDepartments', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsDepartments (
                DepartmentId INT IDENTITY(1,1) PRIMARY KEY,
                DepartmentName NVARCHAR(80) NOT NULL UNIQUE
            );
            INSERT INTO dbo.HrmsDepartments (DepartmentName) VALUES
            ('Medical'), ('Nursing'), ('Pharmacy'), ('Laboratory'), ('Radiology'), ('Admin'), ('Support');
        END

        IF OBJECT_ID('dbo.HrmsEmployees', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsEmployees (
                EmployeeId INT IDENTITY(1,1) PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NULL REFERENCES dbo.Users(UserId) ON DELETE SET NULL,
                EmployeeCode NVARCHAR(16) NOT NULL UNIQUE,
                FullName NVARCHAR(150) NOT NULL,
                DepartmentId INT NOT NULL REFERENCES dbo.HrmsDepartments(DepartmentId),
                RoleTitle NVARCHAR(100) NOT NULL,
                ShiftType NVARCHAR(16) NOT NULL DEFAULT 'Day',
                MonthlyGross DECIMAL(12,2) NOT NULL,
                IsActive BIT NOT NULL DEFAULT 1,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.HrmsAttendanceRecords', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsAttendanceRecords (
                AttendanceId INT IDENTITY(1,1) PRIMARY KEY,
                EmployeeId INT NOT NULL REFERENCES dbo.HrmsEmployees(EmployeeId) ON DELETE CASCADE,
                AttendanceDate DATE NOT NULL,
                Status NVARCHAR(2) NOT NULL,
                CheckInTime TIME NULL,
                CheckOutTime TIME NULL,
                HoursWorked DECIMAL(4,2) NOT NULL DEFAULT 0,
                IsLate BIT NOT NULL DEFAULT 0,
                IsManual BIT NOT NULL DEFAULT 0,
                CONSTRAINT UQ_HrmsAttendance_Employee_Date UNIQUE (EmployeeId, AttendanceDate)
            );
        END

        IF OBJECT_ID('dbo.HrmsLeaveRequests', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsLeaveRequests (
                LeaveRequestId INT IDENTITY(1,1) PRIMARY KEY,
                EmployeeId INT NOT NULL REFERENCES dbo.HrmsEmployees(EmployeeId) ON DELETE CASCADE,
                LeaveType NVARCHAR(16) NOT NULL,
                FromDate DATE NOT NULL,
                ToDate DATE NOT NULL,
                Reason NVARCHAR(300) NOT NULL,
                Status NVARCHAR(16) NOT NULL DEFAULT 'Pending',
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.HrmsPayrollRuns', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsPayrollRuns (
                PayrollRunId INT IDENTITY(1,1) PRIMARY KEY,
                PayMonth NVARCHAR(7) NOT NULL UNIQUE,
                Status NVARCHAR(16) NOT NULL DEFAULT 'draft',
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.CopilotConversations', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotConversations (
                ConversationId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
                UserRole NVARCHAR(50) NOT NULL,
                Title NVARCHAR(120) NOT NULL,
                ActiveSection NVARCHAR(64) NULL,
                IsArchived BIT NOT NULL DEFAULT 0,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotConversations_User_Role_UpdatedAt
                ON dbo.CopilotConversations (UserId, UserRole, UpdatedAt DESC);
        END

        IF OBJECT_ID('dbo.CopilotMessages', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotMessages (
                MessageId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                ConversationId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.CopilotConversations(ConversationId) ON DELETE CASCADE,
                SenderRole NVARCHAR(16) NOT NULL,
                Content NVARCHAR(MAX) NOT NULL,
                AttachmentName NVARCHAR(255) NULL,
                PayloadJson NVARCHAR(MAX) NULL,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotMessages_Conversation_CreatedAt
                ON dbo.CopilotMessages (ConversationId, CreatedAt ASC);
        END

        IF OBJECT_ID('dbo.CopilotActionAudits', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotActionAudits (
                AuditId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId),
                UserRole NVARCHAR(50) NOT NULL,
                EffectiveRole NVARCHAR(50) NOT NULL,
                ConversationId UNIQUEIDENTIFIER NULL,
                MessageId UNIQUEIDENTIFIER NULL,
                ActionType NVARCHAR(80) NOT NULL,
                TargetId NVARCHAR(120) NULL,
                Summary NVARCHAR(400) NOT NULL,
                PayloadJson NVARCHAR(MAX) NOT NULL,
                Status NVARCHAR(24) NOT NULL CHECK (Status IN ('Proposed', 'Executed', 'Cancelled', 'Failed')),
                ResultJson NVARCHAR(MAX) NULL,
                ErrorMessage NVARCHAR(1000) NULL,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                ResolvedAt DATETIME2 NULL
            );
            CREATE INDEX IX_CopilotActionAudits_User_CreatedAt
                ON dbo.CopilotActionAudits (UserId, CreatedAt DESC);
        END

        IF OBJECT_ID('dbo.CopilotMemories', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotMemories (
                MemoryId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
                UserRole NVARCHAR(50) NOT NULL,
                Category NVARCHAR(32) NOT NULL CHECK (Category IN ('preference', 'fact', 'workflow', 'note')),
                Content NVARCHAR(1000) NOT NULL,
                SourceConversationId UNIQUEIDENTIFIER NULL,
                IsActive BIT NOT NULL DEFAULT 1,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotMemories_User_Role_IsActive
                ON dbo.CopilotMemories (UserId, UserRole, IsActive);
        END
        """);
}

app.MapHealthChecks("/health");
app.MapControllers();

app.Run();

file sealed class RedactingTextFormatter : ITextFormatter
{
    private const string OutputTemplate = "[{Timestamp:HH:mm:ss} {Level:u3}] {Message:lj}{NewLine}{Exception}";

    private static readonly Regex ApiKeyRegex = new(
        @"(?<![0-9A-Za-z])(?:AIza|AQ\.)[0-9A-Za-z_\-]{20,}",
        RegexOptions.Compiled);

    private static readonly Regex ConnectionPasswordRegex = new(
        @"((?:Password|Pwd)\s*=\s*)([^;""\r\n]+)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex BearerTokenRegex = new(
        @"(Bearer\s+)[A-Za-z0-9\-._~+/]{20,}=*",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex GoogleKeyHeaderRegex = new(
        @"(x-goog-api-key\s*[:=]\s*)([^\s,;'" + "\"" + @"}\]]+)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex SigningKeyRegex = new(
        @"(""?SigningKey""?\s*[:=]\s*""?)([^"",\r\n;}\s]+)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private readonly MessageTemplateTextFormatter _inner = new(OutputTemplate);

    public void Format(LogEvent logEvent, TextWriter output)
    {
        using var buffer = new StringWriter();
        _inner.Format(logEvent, buffer);
        var text = buffer.ToString();
        text = ApiKeyRegex.Replace(text, "[REDACTED_API_KEY]");
        text = ConnectionPasswordRegex.Replace(text, "$1[REDACTED]");
        text = BearerTokenRegex.Replace(text, "$1[REDACTED]");
        text = GoogleKeyHeaderRegex.Replace(text, "$1[REDACTED]");
        text = SigningKeyRegex.Replace(text, "$1[REDACTED]");
        output.Write(text);
    }
}
