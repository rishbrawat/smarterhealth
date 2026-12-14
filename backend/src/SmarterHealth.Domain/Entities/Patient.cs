using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Enums;
using SmarterHealth.Domain.Events;
using SmarterHealth.Domain.ValueObjects;

namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Aggregate root representing a registered clinical patient and demographic dossier.
/// </summary>
public sealed class Patient : AggregateRoot
{
    /// <summary>Gets the unique identifier of the patient.</summary>
    public Guid PatientId { get; private set; }

    /// <summary>Gets the unique sequential Medical Record Number.</summary>
    public string MRN { get; private set; } = string.Empty;

    /// <summary>Gets the patient's legal first name.</summary>
    public string FirstName { get; private set; } = string.Empty;

    /// <summary>Gets the patient's optional middle name.</summary>
    public string? MiddleName { get; private set; }

    /// <summary>Gets the patient's legal last name.</summary>
    public string LastName { get; private set; } = string.Empty;

    /// <summary>Gets the patient's date of birth.</summary>
    public DateOnly DateOfBirth { get; private set; }

    /// <summary>Gets the patient's recorded gender identity.</summary>
    public string Gender { get; private set; } = string.Empty;

    /// <summary>Gets the optional marital status.</summary>
    public string? MaritalStatus { get; private set; }

    /// <summary>Gets the optional preferred spoken language.</summary>
    public string? PreferredLanguage { get; private set; }

    /// <summary>Gets the optional ABO/Rh blood group.</summary>
    public string? BloodGroup { get; private set; }

    /// <summary>Gets the owned contact information value object.</summary>
    public ContactInfo Contact { get; private set; } = null!;

    /// <summary>Gets the owned residential address value object.</summary>
    public Address ResidentialAddress { get; private set; } = null!;

    /// <summary>Gets the owned emergency contact value object.</summary>
    public EmergencyContact EmergencyContact { get; private set; } = null!;

    /// <summary>Gets optional documented clinical allergies.</summary>
    public string? Allergies { get; private set; }

    /// <summary>Gets the owned primary insurance coverage value object.</summary>
    public InsuranceCoverage Insurance { get; private set; } = null!;

    /// <summary>Gets the registration channel (<c>Manual</c> or <c>AI</c>).</summary>
    public string RegistrationSource { get; private set; } = RegistrationSources.Manual;

    /// <summary>Gets a value indicating whether the patient chart is active.</summary>
    public bool IsActive { get; private set; } = true;

    /// <summary>Gets the identifier of the staff member who registered the patient.</summary>
    public Guid RegisteredByUserId { get; private set; }

    /// <summary>Gets the navigation reference to the staff member who registered the patient.</summary>
    public User? RegisteredBy { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the UTC last-modified timestamp.</summary>
    public DateTime UpdatedAt { get; private set; }

    /// <summary>Gets the collection of pre-authorization requests linked to this patient.</summary>
    public ICollection<PreAuthorization> PreAuthorizations { get; private set; } = new List<PreAuthorization>();

    private Patient() { }

    /// <summary>
    /// Registers a new active patient aggregate and raises <see cref="PatientRegisteredDomainEvent"/>.
    /// </summary>
    public static Patient Register(
        string mrn,
        string firstName,
        string? middleName,
        string lastName,
        DateOnly dateOfBirth,
        string gender,
        string? maritalStatus,
        string? preferredLanguage,
        string? bloodGroup,
        ContactInfo contact,
        Address residentialAddress,
        EmergencyContact emergencyContact,
        string? allergies,
        InsuranceCoverage insurance,
        string registrationSource,
        Guid registeredByUserId)
    {
        var now = DateTime.UtcNow;
        var patient = new Patient
        {
            PatientId = Guid.NewGuid(),
            MRN = mrn,
            FirstName = firstName.Trim(),
            MiddleName = NormalizeOptional(middleName),
            LastName = lastName.Trim(),
            DateOfBirth = dateOfBirth,
            Gender = gender,
            MaritalStatus = NormalizeOptional(maritalStatus),
            PreferredLanguage = NormalizeOptional(preferredLanguage),
            BloodGroup = NormalizeOptional(bloodGroup),
            Contact = contact,
            ResidentialAddress = residentialAddress,
            EmergencyContact = emergencyContact,
            Allergies = NormalizeOptional(allergies),
            Insurance = insurance,
            RegistrationSource = registrationSource == RegistrationSources.Ai
                ? RegistrationSources.Ai
                : RegistrationSources.Manual,
            IsActive = true,
            RegisteredByUserId = registeredByUserId,
            CreatedAt = now,
            UpdatedAt = now
        };

        patient.RaiseDomainEvent(new PatientRegisteredDomainEvent(
            Guid.NewGuid(), now, patient.PatientId, patient.MRN, patient.RegistrationSource, registeredByUserId));

        return patient;
    }

    /// <summary>
    /// Updates patient demographic, contact, address, and coverage details and raises <see cref="PatientDemographicsUpdatedDomainEvent"/>.
    /// </summary>
    public void UpdateDemographics(
        string firstName,
        string? middleName,
        string lastName,
        DateOnly dateOfBirth,
        string gender,
        string? maritalStatus,
        string? preferredLanguage,
        string? bloodGroup,
        ContactInfo contact,
        Address residentialAddress,
        EmergencyContact emergencyContact,
        string? allergies,
        InsuranceCoverage insurance,
        Guid updatedByUserId)
    {
        FirstName = firstName.Trim();
        MiddleName = NormalizeOptional(middleName);
        LastName = lastName.Trim();
        DateOfBirth = dateOfBirth;
        Gender = gender;
        MaritalStatus = NormalizeOptional(maritalStatus);
        PreferredLanguage = NormalizeOptional(preferredLanguage);
        BloodGroup = NormalizeOptional(bloodGroup);
        Contact = contact;
        ResidentialAddress = residentialAddress;
        EmergencyContact = emergencyContact;
        Allergies = NormalizeOptional(allergies);
        Insurance = insurance;
        UpdatedAt = DateTime.UtcNow;

        RaiseDomainEvent(new PatientDemographicsUpdatedDomainEvent(
            Guid.NewGuid(), UpdatedAt, PatientId, MRN, updatedByUserId));
    }

    /// <summary>
    /// Soft-deletes the patient record while retaining historical audit and pre-authorization referential integrity.
    /// </summary>
    public void Deactivate()
    {
        IsActive = false;
        UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>
    /// Calculates the patient's age in completed years as of <paramref name="referenceDate"/> (or UTC today).
    /// </summary>
    public int CalculateAge(DateOnly? referenceDate = null)
    {
        var today = referenceDate ?? DateOnly.FromDateTime(DateTime.UtcNow);
        var age = today.Year - DateOfBirth.Year;
        if (DateOfBirth > today.AddYears(-age)) age--;
        return Math.Max(0, age);
    }

    private static string? NormalizeOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
