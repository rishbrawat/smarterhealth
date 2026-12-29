using Microsoft.Extensions.Configuration;
using SmarterHealth.Api.Services.Copilot;

namespace SmarterHealth.Tests;

public sealed class CopilotReferenceIdFormatterTests
{
    private static byte[] MakeKey(string value) =>
        CopilotReferenceIdFormatter.ResolveKey(
            new ConfigurationBuilder()
                .AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Exports:ReferenceKey"] = value
                })
                .Build());

    [Fact]
    public void Format_IsDeterministicAndHidesRawIds()
    {
        var key = MakeKey("unit-test-export-key-at-least-32-chars");
        var guid = Guid.Parse("12345678-abcd-ef01-2345-6789abcdef01");

        var first = CopilotReferenceIdFormatter.Format("USR", "user", guid.ToString("N"), key);
        var second = CopilotReferenceIdFormatter.Format("USR", "user", guid.ToString("N"), key);

        Assert.Equal(first, second);
        Assert.Matches("^USR-[0-9A-HJKMNP-TV-Z]{10}$", first);
        Assert.DoesNotContain("12345678", first, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Format_SeparatesEntityKindsAndKeys()
    {
        var keyA = MakeKey("key-alpha-1234567890-1234567890");
        var keyB = MakeKey("key-bravo-1234567890-1234567890");

        var leaveRef = CopilotReferenceIdFormatter.Format("LV", "leave", "42", keyA);
        var attRef = CopilotReferenceIdFormatter.Format("ATT", "attendance", "42", keyA);
        var leaveRefOtherKey = CopilotReferenceIdFormatter.Format("LV", "leave", "42", keyB);

        Assert.NotEqual(leaveRef["LV-".Length..], attRef["ATT-".Length..]);
        Assert.NotEqual(leaveRef, leaveRefOtherKey);
        Assert.DoesNotContain("42", leaveRef, StringComparison.Ordinal);
    }

    [Fact]
    public void ResolveKey_PrefersExplicitExportKeyOverJwtAndThrowsWhenMissing()
    {
        var withBoth = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Exports:ReferenceKey"] = "explicit-export-key",
                ["Jwt:SigningKey"] = "jwt-signing-key-value-32-chars-min"
            })
            .Build();
        var jwtOnly = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Jwt:SigningKey"] = "jwt-signing-key-value-32-chars-min"
            })
            .Build();
        var empty = new ConfigurationBuilder().Build();

        Assert.NotEqual(
            CopilotReferenceIdFormatter.ResolveKey(withBoth),
            CopilotReferenceIdFormatter.ResolveKey(jwtOnly));
        Assert.Throws<InvalidOperationException>(() => CopilotReferenceIdFormatter.ResolveKey(empty));
    }
}
