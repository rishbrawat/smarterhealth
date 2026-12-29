using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Produces stable, non-enumerable, human-readable opaque reference IDs for records that do not
/// have a persisted business key (users, leave requests, attendance rows) without leaking raw
/// database GUIDs or sequential primary keys.
/// </summary>
public static class CopilotReferenceIdFormatter
{
    private const string Alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford-style Base32 (no I, L, O, U)
    private const string KeyDerivationLabel = "smarterhealth:export-ref-id:v1";
    private const int CodeLength = 10; // 50 bits of HMAC output per reference

    /// <summary>
    /// Derives a domain-separated 32-byte HMAC key from <c>Exports:ReferenceKey</c> when configured,
    /// otherwise derives a subkey from <c>Jwt:SigningKey</c>. Never uses the JWT key directly.
    /// </summary>
    public static byte[] ResolveKey(IConfiguration configuration)
    {
        var explicitKey = configuration["Exports:ReferenceKey"];
        if (!string.IsNullOrWhiteSpace(explicitKey))
        {
            return SHA256.HashData(Encoding.UTF8.GetBytes(explicitKey));
        }

        var jwtSigningKey = configuration["Jwt:SigningKey"];
        if (!string.IsNullOrWhiteSpace(jwtSigningKey))
        {
            return HMACSHA256.HashData(
                Encoding.UTF8.GetBytes(jwtSigningKey),
                Encoding.UTF8.GetBytes(KeyDerivationLabel));
        }

        throw new InvalidOperationException(
            "Configure Exports:ReferenceKey (or Jwt:SigningKey) to generate secure export reference IDs.");
    }

    /// <summary>Formats a deterministic keyed reference ID such as <c>USR-7K3M9Q2P8R</c>.</summary>
    public static string Format(string prefix, string entityKind, string rawId, byte[] key)
    {
        if (string.IsNullOrWhiteSpace(prefix))
            throw new ArgumentException("Prefix is required.", nameof(prefix));
        if (string.IsNullOrWhiteSpace(entityKind))
            throw new ArgumentException("Entity kind is required.", nameof(entityKind));
        if (string.IsNullOrWhiteSpace(rawId))
            throw new ArgumentException("Raw ID is required.", nameof(rawId));
        if (key is null || key.Length == 0)
            throw new ArgumentException("Key must be non-empty.", nameof(key));

        var payload = Encoding.UTF8.GetBytes($"{entityKind.Trim().ToLowerInvariant()}:{rawId.Trim()}");
        var mac = HMACSHA256.HashData(key, payload);
        var encoded = EncodeBase32(mac, CodeLength);
        return $"{prefix.Trim().ToUpperInvariant()}-{encoded}";
    }

    private static string EncodeBase32(byte[] bytes, int length)
    {
        var chars = new char[length];
        int buffer = 0;
        int bitsLeft = 0;
        int byteIndex = 0;

        for (int i = 0; i < length; i++)
        {
            while (bitsLeft < 5)
            {
                buffer = (buffer << 8) | bytes[byteIndex++];
                bitsLeft += 8;
            }
            bitsLeft -= 5;
            chars[i] = Alphabet[(buffer >> bitsLeft) & 0x1F];
        }

        return new string(chars);
    }
}
