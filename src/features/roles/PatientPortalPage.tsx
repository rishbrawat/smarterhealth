import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import type { PatientRecord, PreAuthorizationRecord } from '../../shared/types/healthcare';
import { AlertBanner, EmptyLedger, PageHeader } from '../../shared/ui/Primitives';
import { formatEditorialDate, preAuthStatusInk } from '../../shared/utils/formatters';

export function PatientPortalPage() {
  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [preAuths, setPreAuths] = useState<PreAuthorizationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPortal = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.getPatientPortalMe(signal);
      setPatient(response.patient);
      setPreAuths(response.preAuthorizations);
    } catch (err: unknown) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load your patient profile.');
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadPortal(controller.signal);
    return () => controller.abort();
  }, [loadPortal]);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={patient ? `MRN ${patient.mrn}` : 'Patient Portal'}
        title="My Health Profile"
        subtitle="View your registered demographic record and track the status of your insurance pre-authorization requests."
        actions={
          <button
            type="button"
            onClick={() => void loadPortal()}
            aria-label="Refresh profile"
            className="p-2 text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule)] hover:border-[var(--rule-strong)] rounded-sm transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        }
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
          <div className="h-44 bg-[var(--surface)] border border-[var(--rule)] rounded-md animate-pulse" />
        </div>
      ) : !patient ? (
        <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md">
          <EmptyLedger
            title="No linked patient chart found for your email"
            description="Ask the Front Desk team to register or update your patient demographic record with your account email address to link your chart here."
          />
        </section>
      ) : (
        <>
          <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 sm:p-8">
            <div className="pb-4 border-b border-[var(--rule)] flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-medium text-[var(--ink)]">
                {patient.firstName} {patient.middleName ? `${patient.middleName} ` : ''}
                {patient.lastName}
              </h2>
              <span className="font-mono text-xs tabular-nums text-[var(--accent)] font-medium">
                {patient.mrn}
              </span>
            </div>

            <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Date of Birth</dt>
                <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                  {patient.dateOfBirth} ({patient.age} yrs)
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Gender / Blood Group</dt>
                <dd className="mt-0.5 text-[var(--ink)]">
                  {patient.gender}
                  {patient.bloodGroup ? ` · ${patient.bloodGroup}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Primary Phone</dt>
                <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                  {patient.phone}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Primary Insurance</dt>
                <dd className="mt-0.5 text-[var(--ink)]">
                  {patient.primaryInsuranceProvider ?? 'Self-Pay / Unspecified'}
                  {patient.insurancePolicyNumber && (
                    <span className="block font-mono text-xs text-[var(--ink-muted)]">
                      {patient.insurancePolicyNumber}
                    </span>
                  )}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[var(--ink-muted)]">Residential Address</dt>
                <dd className="mt-0.5 text-[var(--ink)]">
                  {patient.addressLine1}
                  {patient.addressLine2 ? `, ${patient.addressLine2}` : ''}, {patient.city},{' '}
                  {patient.stateProvince} {patient.postalCode}, {patient.country}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[var(--ink-muted)]">Recorded Allergies</dt>
                <dd className="mt-0.5 text-[var(--ink)]">
                  {patient.allergies ?? 'None reported'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--rule)]">
              <h2 className="text-base font-medium text-[var(--ink)]">Pre-Authorization Status</h2>
            </div>

            {preAuths.length === 0 ? (
              <EmptyLedger
                title="No pre-authorization requests on file"
                description="When Front Desk submits an insurance pre-authorization for your care, status updates will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 text-[11px] font-medium text-[var(--ink-muted)]">
                      <th className="py-3 px-6">Reference</th>
                      <th className="py-3 px-4">Procedure</th>
                      <th className="py-3 px-4">Payer</th>
                      <th className="py-3 px-4">Service Date</th>
                      <th className="py-3 px-6 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rule)] text-sm">
                    {preAuths.map((pa) => (
                      <tr key={pa.preAuthId}>
                        <td className="py-3.5 px-6 font-mono text-xs tabular-nums font-medium text-[var(--accent)] whitespace-nowrap">
                          {pa.referenceNumber}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[var(--ink)]">
                          <span className="font-mono font-medium mr-1.5">{pa.procedureCode}</span>
                          {pa.procedureDescription}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[var(--ink-secondary)]">
                          {pa.insuranceProvider}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[var(--ink-secondary)] whitespace-nowrap">
                          {formatEditorialDate(pa.requestedServiceDate)}
                        </td>
                        <td
                          className={`py-3.5 px-6 text-right text-xs font-semibold whitespace-nowrap ${preAuthStatusInk(pa.status)}`}
                        >
                          {pa.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
