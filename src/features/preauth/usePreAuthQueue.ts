import { useCallback, useEffect, useReducer, useState } from 'react';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../shared/api/apiClient';
import type {
  PatientRecord,
  PreAuthSortField,
  PreAuthStatus,
  PreAuthorizationRecord,
  SortDirection,
} from '../../shared/types/healthcare';
import { downloadCsv, fetchAllPages, type CsvColumn } from '../../shared/utils/csvExport';
import { useDataChanged } from '../../shared/utils/dataEvents';

export type PreAuthStatusFilter = '' | PreAuthStatus;

const PREAUTH_CSV_COLUMNS: CsvColumn<PreAuthorizationRecord>[] = [
  { header: 'Reference', value: (r) => r.referenceNumber },
  { header: 'Patient MRN', value: (r) => r.patientMRN },
  { header: 'Patient Name', value: (r) => r.patientName },
  { header: 'Insurance Provider', value: (r) => r.insuranceProvider },
  { header: 'Policy Number', value: (r) => r.policyNumber },
  { header: 'Diagnosis Code', value: (r) => r.diagnosisCode },
  { header: 'Diagnosis Description', value: (r) => r.diagnosisDescription },
  { header: 'Procedure Code', value: (r) => r.procedureCode },
  { header: 'Procedure Description', value: (r) => r.procedureDescription },
  { header: 'Service Date', value: (r) => r.requestedServiceDate },
  { header: 'Urgency', value: (r) => r.urgencyLevel },
  { header: 'Status', value: (r) => r.status },
  { header: 'Estimated Cost', value: (r) => r.estimatedCost },
  { header: 'Payer Auth Code', value: (r) => r.payerAuthorizationCode },
  { header: 'Submitted At', value: (r) => r.createdAt },
];

interface QueueQueryState {
  page: number;
  pageSize: number;
  sortBy: PreAuthSortField;
  sortDir: SortDirection;
  search: string;
  statusFilter: PreAuthStatusFilter;
}

type QueueQueryAction =
  | { type: 'SET_SEARCH'; value: string }
  | { type: 'SET_STATUS'; value: PreAuthStatusFilter }
  | { type: 'SET_PAGE'; value: number }
  | { type: 'SET_PAGE_SIZE'; value: number }
  | { type: 'TOGGLE_SORT'; field: PreAuthSortField };

const INITIAL_QUERY_STATE: QueueQueryState = {
  page: 1,
  pageSize: 10,
  sortBy: 'createdAt',
  sortDir: 'desc',
  search: '',
  statusFilter: '',
};

function queryReducer(state: QueueQueryState, action: QueueQueryAction): QueueQueryState {
  switch (action.type) {
    case 'SET_SEARCH':
      return { ...state, search: action.value, page: 1 };
    case 'SET_STATUS':
      return { ...state, statusFilter: action.value, page: 1 };
    case 'SET_PAGE':
      return { ...state, page: action.value };
    case 'SET_PAGE_SIZE':
      return { ...state, pageSize: action.value, page: 1 };
    case 'TOGGLE_SORT':
      return {
        ...state,
        page: 1,
        sortBy: action.field,
        sortDir:
          state.sortBy === action.field
            ? state.sortDir === 'asc'
              ? 'desc'
              : 'asc'
            : action.field === 'createdAt'
              ? 'desc'
              : 'asc',
      };
  }
}

interface QueueDataState {
  records: PreAuthorizationRecord[];
  totalCount: number;
  totalPages: number;
  patients: PatientRecord[];
  loading: boolean;
  error: string | null;
}

type QueueDataAction =
  | { type: 'LOAD_START' }
  | {
      type: 'LOAD_SUCCESS';
      records: PreAuthorizationRecord[];
      totalCount: number;
      totalPages: number;
      patients?: PatientRecord[];
    }
  | { type: 'LOAD_ERROR'; error: string }
  | { type: 'CLEAR_ERROR' };

const INITIAL_DATA_STATE: QueueDataState = {
  records: [],
  totalCount: 0,
  totalPages: 1,
  patients: [],
  loading: true,
  error: null,
};

function dataReducer(state: QueueDataState, action: QueueDataAction): QueueDataState {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: true, error: null };
    case 'LOAD_SUCCESS':
      return {
        records: action.records,
        totalCount: action.totalCount,
        totalPages: action.totalPages,
        patients: action.patients ?? state.patients,
        loading: false,
        error: null,
      };
    case 'LOAD_ERROR':
      return { ...state, loading: false, error: action.error };
    case 'CLEAR_ERROR':
      return { ...state, error: null };
  }
}

export function usePreAuthQueue(canCreate: boolean) {
  const [query, dispatchQuery] = useReducer(queryReducer, INITIAL_QUERY_STATE);
  const [data, dispatchData] = useReducer(dataReducer, INITIAL_DATA_STATE);
  const [checkedRows, setCheckedRows] = useState<Record<string, PreAuthorizationRecord>>({});
  const [exportingAll, setExportingAll] = useState(false);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      dispatchData({ type: 'LOAD_START' });
      try {
        const [authPage, patientPage] = await Promise.all([
          apiClient.getPreAuthorizations(
            {
              status: query.statusFilter || undefined,
              search: query.search.trim() || undefined,
              sortBy: query.sortBy,
              sortDir: query.sortDir,
              pageNumber: query.page,
              pageSize: query.pageSize,
            },
            signal
          ),
          canCreate
            ? apiClient.getPatients({ pageSize: 100, sortBy: 'lastName', sortDir: 'asc' }, signal)
            : Promise.resolve(null),
        ]);
        if (signal?.aborted) return;
        dispatchData({
          type: 'LOAD_SUCCESS',
          records: authPage.items,
          totalCount: authPage.totalCount,
          totalPages: authPage.totalPages,
          patients: patientPage ? patientPage.items : undefined,
        });
      } catch (err: unknown) {
        if (!isAbortError(err) && !signal?.aborted) {
          dispatchData({
            type: 'LOAD_ERROR',
            error:
              err instanceof Error ? err.message : 'Unable to load pre-authorization requests.',
          });
        }
      }
    },
    [query.statusFilter, query.search, query.sortBy, query.sortDir, query.page, query.pageSize, canCreate]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadData(controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadData]);

  useDataChanged(['preauths'], () => {
    void loadData();
  });

  const selectedRecords = Object.values(checkedRows);
  const allOnPageChecked =
    data.records.length > 0 && data.records.every((r) => Boolean(checkedRows[r.preAuthId]));

  function toggleRowChecked(item: PreAuthorizationRecord) {
    setCheckedRows((prev) => {
      const next = { ...prev };
      if (next[item.preAuthId]) {
        delete next[item.preAuthId];
      } else {
        next[item.preAuthId] = item;
      }
      return next;
    });
  }

  function togglePageChecked() {
    setCheckedRows((prev) => {
      const next = { ...prev };
      if (allOnPageChecked) {
        data.records.forEach((r) => delete next[r.preAuthId]);
      } else {
        data.records.forEach((r) => {
          next[r.preAuthId] = r;
        });
      }
      return next;
    });
  }

  function clearSelection() {
    setCheckedRows({});
  }

  function handleExportSingle(item: PreAuthorizationRecord) {
    downloadCsv(`smarterhealth-preauth-${item.referenceNumber}`, PREAUTH_CSV_COLUMNS, [item]);
    toast.success(`Exported ${item.referenceNumber} to CSV.`);
  }

  function handleExportSelected() {
    if (selectedRecords.length === 0) return;
    downloadCsv('smarterhealth-preauth-selected', PREAUTH_CSV_COLUMNS, selectedRecords);
    toast.success(`Exported ${selectedRecords.length} selected pre-authorization records to CSV.`);
  }

  async function handleExportAll() {
    if (data.totalCount === 0) return;
    if (data.totalPages <= 1 && data.records.length === data.totalCount) {
      downloadCsv('smarterhealth-preauth-all', PREAUTH_CSV_COLUMNS, data.records);
      toast.success(`Exported ${data.records.length} pre-authorization records to CSV.`);
      return;
    }

    setExportingAll(true);
    try {
      const all = await fetchAllPages((pageNumber) =>
        apiClient.getPreAuthorizations({
          status: query.statusFilter || undefined,
          search: query.search || undefined,
          sortBy: query.sortBy,
          sortDir: query.sortDir,
          pageNumber,
          pageSize: 100,
        })
      );
      downloadCsv('smarterhealth-preauth-all', PREAUTH_CSV_COLUMNS, all);
      toast.success(`Exported ${all.length} pre-authorization records to CSV.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to export pre-authorization records.');
    } finally {
      setExportingAll(false);
    }
  }

  function reloadFromFirstPage() {
    if (query.page === 1) {
      void loadData();
    } else {
      dispatchQuery({ type: 'SET_PAGE', value: 1 });
    }
  }

  return {
    query,
    data,
    hasFilters: Boolean(query.search || query.statusFilter),
    checkedRows,
    selectedRecords,
    allOnPageChecked,
    exportingAll,
    setSearch: (value: string) => dispatchQuery({ type: 'SET_SEARCH', value }),
    setStatusFilter: (value: PreAuthStatusFilter) => dispatchQuery({ type: 'SET_STATUS', value }),
    setPage: (value: number) => dispatchQuery({ type: 'SET_PAGE', value }),
    setPageSize: (value: number) => dispatchQuery({ type: 'SET_PAGE_SIZE', value }),
    handleSort: (field: PreAuthSortField) => dispatchQuery({ type: 'TOGGLE_SORT', field }),
    clearError: () => dispatchData({ type: 'CLEAR_ERROR' }),
    reload: () => void loadData(),
    reloadFromFirstPage,
    toggleRowChecked,
    togglePageChecked,
    clearSelection,
    handleExportSingle,
    handleExportSelected,
    handleExportAll,
  };
}
