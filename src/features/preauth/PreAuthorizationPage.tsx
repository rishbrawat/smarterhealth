import { useEffect, useReducer } from 'react';
import { Download, Plus } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { PatientRecord, PreAuthorizationRecord } from '../../shared/types/healthcare';
import { AlertBanner, PageHeader } from '../../shared/ui/Primitives';
import { PreAuthComposerForm } from './PreAuthComposerForm';
import { PreAuthDecisionDrawer } from './PreAuthDecisionDrawer';
import { PreAuthFiltersBar } from './PreAuthFiltersBar';
import { PreAuthLedgerTable } from './PreAuthLedgerTable';
import { usePreAuthQueue } from './usePreAuthQueue';

interface PreAuthorizationPageProps {
  canCreate: boolean;
  canUpdateStatus: boolean;
  onGoToRegistration: () => void;
}

interface PageUiState {
  showComposer: boolean;
  prefillPatient: PatientRecord | null;
  selected: PreAuthorizationRecord | null;
  successNotice: string | null;
}

type PageUiAction =
  | { type: 'OPEN_COMPOSER'; patient?: PatientRecord | null }
  | { type: 'TOGGLE_COMPOSER' }
  | { type: 'CLOSE_COMPOSER' }
  | { type: 'CREATED'; notice: string }
  | { type: 'SELECT_RECORD'; record: PreAuthorizationRecord | null }
  | { type: 'CLEAR_NOTICE' };

const INITIAL_UI_STATE: PageUiState = {
  showComposer: false,
  prefillPatient: null,
  selected: null,
  successNotice: null,
};

function pageUiReducer(state: PageUiState, action: PageUiAction): PageUiState {
  switch (action.type) {
    case 'OPEN_COMPOSER':
      return {
        ...state,
        showComposer: true,
        prefillPatient: action.patient ?? state.prefillPatient,
      };
    case 'TOGGLE_COMPOSER':
      return { ...state, showComposer: !state.showComposer };
    case 'CLOSE_COMPOSER':
      return { ...state, showComposer: false, prefillPatient: null };
    case 'CREATED':
      return {
        ...state,
        showComposer: false,
        prefillPatient: null,
        successNotice: action.notice,
      };
    case 'SELECT_RECORD':
      return { ...state, selected: action.record };
    case 'CLEAR_NOTICE':
      return { ...state, successNotice: null };
  }
}

export function PreAuthorizationPage({
  canCreate,
  canUpdateStatus,
  onGoToRegistration,
}: PreAuthorizationPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queue = usePreAuthQueue(canCreate);
  const [ui, dispatchUi] = useReducer(pageUiReducer, INITIAL_UI_STATE);

  useEffect(() => {
    const state = location.state as {
      prefillPatient?: PatientRecord;
      inspectPreAuth?: PreAuthorizationRecord;
    } | null;
    if (state?.prefillPatient && canCreate) {
      dispatchUi({ type: 'OPEN_COMPOSER', patient: state.prefillPatient });
      navigate(location.pathname, { replace: true, state: null });
    } else if (state?.inspectPreAuth) {
      dispatchUi({ type: 'SELECT_RECORD', record: state.inspectPreAuth });
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [canCreate, location.pathname, location.state, navigate]);

  return (
    <div className="space-y-6">
      <div className={`space-y-6 ${ui.selected ? 'no-print' : ''}`}>
        <PageHeader
          eyebrow={`${queue.data.totalCount} ${queue.data.totalCount === 1 ? 'request' : 'requests'} in queue`}
          title="Pre-Authorization"
          subtitle="Initiate payer authorization requests, document ICD-10 and CPT medical necessity, and track determination milestones."
          actions={
            <>
              {queue.selectedRecords.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={queue.handleExportSelected}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--ink)] bg-[var(--surface)] border border-[var(--accent)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Selected ({queue.selectedRecords.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={queue.clearSelection}
                    className="px-2 py-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    Clear
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={queue.data.totalCount === 0 || queue.exportingAll}
                onClick={() => void queue.handleExportAll()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-45 rounded-sm transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {queue.exportingAll ? 'Exporting…' : `Export All (${queue.data.totalCount})`}
                </span>
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => dispatchUi({ type: 'TOGGLE_COMPOSER' })}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{ui.showComposer ? 'Hide Request Form' : 'New Pre-Authorization'}</span>
                </button>
              )}
            </>
          }
        />

        {ui.successNotice && (
          <AlertBanner
            tone="success"
            message={ui.successNotice}
            onDismiss={() => dispatchUi({ type: 'CLEAR_NOTICE' })}
          />
        )}

        {queue.data.error && (
          <AlertBanner tone="error" message={queue.data.error} onDismiss={queue.clearError} />
        )}

        {ui.showComposer && canCreate && (
          <PreAuthComposerForm
            patients={queue.data.patients}
            initialPatient={ui.prefillPatient}
            onCancel={() => dispatchUi({ type: 'CLOSE_COMPOSER' })}
            onCreated={(created) => {
              const message = `Submitted pre-authorization ${created.referenceNumber} for ${created.patientName}.`;
              dispatchUi({ type: 'CREATED', notice: message });
              toast.success(message);
              queue.reloadFromFirstPage();
            }}
            onGoToRegistration={onGoToRegistration}
          />
        )}

        <PreAuthFiltersBar
          search={queue.query.search}
          statusFilter={queue.query.statusFilter}
          onSearchChange={queue.setSearch}
          onStatusChange={queue.setStatusFilter}
        />

        <PreAuthLedgerTable
          records={queue.data.records}
          loading={queue.data.loading}
          hasFilters={queue.hasFilters}
          canCreate={canCreate}
          showComposer={ui.showComposer}
          sortBy={queue.query.sortBy}
          sortDir={queue.query.sortDir}
          page={queue.query.page}
          pageSize={queue.query.pageSize}
          totalPages={queue.data.totalPages}
          totalCount={queue.data.totalCount}
          checkedRows={queue.checkedRows}
          allOnPageChecked={queue.allOnPageChecked}
          onSort={queue.handleSort}
          onTogglePageChecked={queue.togglePageChecked}
          onToggleRowChecked={queue.toggleRowChecked}
          onSelectRecord={(record) => dispatchUi({ type: 'SELECT_RECORD', record })}
          onExportSingle={queue.handleExportSingle}
          onPageChange={queue.setPage}
          onPageSizeChange={queue.setPageSize}
          onOpenComposer={() => dispatchUi({ type: 'OPEN_COMPOSER' })}
        />
      </div>

      <PreAuthDecisionDrawer
        record={ui.selected}
        canUpdateStatus={canUpdateStatus}
        onClose={() => dispatchUi({ type: 'SELECT_RECORD', record: null })}
        onUpdated={(updated) => {
          dispatchUi({ type: 'SELECT_RECORD', record: updated });
          queue.reload();
        }}
      />
    </div>
  );
}
