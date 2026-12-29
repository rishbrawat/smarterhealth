using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Infrastructure.AI;
using SmarterHealth.Infrastructure.Persistence;
using SmarterHealth.Infrastructure.Persistence.Hrms;
using SmarterHealth.Infrastructure.Security;

namespace SmarterHealth.Infrastructure;

/// <summary>
/// Registers EF Core 10 SQL Server contexts, cryptographic security services, and external AI intake adapters.
/// </summary>
public static class DependencyInjection
{
    /// <summary>Adds SmarterHealth Infrastructure services to <paramref name="services"/>.</summary>
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("SQL Server connection string 'DefaultConnection' is not configured.");

        services.AddDbContext<SmarterHealthDbContext>(options =>
            options.UseSqlServer(connectionString, sql =>
            {
                sql.EnableRetryOnFailure(maxRetryCount: 3, maxRetryDelay: TimeSpan.FromSeconds(5), errorNumbersToAdd: null);
                sql.MigrationsAssembly(typeof(SmarterHealthDbContext).Assembly.FullName);
                sql.CommandTimeout(30);
            }));

        services.AddScoped<IApplicationWriteDbContext>(sp => sp.GetRequiredService<SmarterHealthDbContext>());
        services.AddScoped<IApplicationReadDbContext, SmarterHealthReadDbContext>();

        // Dapper repositories scoped exclusively to HRMS
        services.AddScoped<IHrmsEmployeeRepository, HrmsEmployeeDapperRepository>();
        services.AddScoped<IHrmsAttendanceRepository, HrmsAttendanceDapperRepository>();
        services.AddScoped<IHrmsLeaveRepository, HrmsLeaveDapperRepository>();
        services.AddScoped<IHrmsPayrollRepository, HrmsPayrollDapperRepository>();

        services.AddSingleton<IPasswordHasher, BcryptPasswordHasher>();
        services.AddSingleton<IJwtTokenGenerator, JwtTokenGenerator>();
        services.AddSingleton<IRefreshTokenService, RefreshTokenService>();
        services.AddSingleton<IGeminiKeyProvider, GeminiKeyProvider>();
        services.AddHttpClient("GeminiClient", client => client.Timeout = TimeSpan.FromSeconds(45));
        services.AddScoped<IAiPatientIntakeService, GeminiPatientIntakeService>();

        return services;
    }
}
