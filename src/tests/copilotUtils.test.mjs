import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  filterSlashCommands,
  isSlashCommandQuery,
  SLASH_COMMANDS,
} from '../features/ai/utils/slashCommands.ts';
import {
  DEFAULT_COPILOT_SETTINGS,
  loadCopilotSettings,
  saveCopilotSettings,
} from '../features/ai/utils/copilotSettings.ts';
import {
  formatEditorialDate,
  formatWeekdayShort,
  preAuthStatusInk,
  ROLE_LABELS,
  smartTitleCase,
  urgencyInk,
} from '../shared/utils/formatters.ts';
import { escapeCsvCell, fetchAllPages } from '../shared/utils/csvExport.ts';

describe('slashCommands', () => {
  it('detects in-progress slash command queries', () => {
    assert.equal(isSlashCommandQuery('/'), true);
    assert.equal(isSlashCommandQuery('/help'), true);
    assert.equal(isSlashCommandQuery('/add-employee'), true);
    assert.equal(isSlashCommandQuery('/add-employee name="Jane"'), false);
    assert.equal(isSlashCommandQuery(' /help'), false);
    assert.equal(isSlashCommandQuery('hello'), false);
    assert.equal(isSlashCommandQuery(''), false);
  });

  it('scopes commands accurately by role when write access is enabled', () => {
    const admin = filterSlashCommands('/', 'Admin', true).map((c) => c.command);
    assert.equal(admin.length, SLASH_COMMANDS.length);

    const doctor = filterSlashCommands('/', 'Doctor', true).map((c) => c.command);
    assert.deepEqual(doctor, ['/help', '/update-preauth', '/remember', '/export']);

    const frontDesk = filterSlashCommands('/', 'FrontDesk', true).map((c) => c.command);
    assert.deepEqual(frontDesk, [
      '/help',
      '/register-patient',
      '/update-patient',
      '/create-preauth',
      '/update-preauth',
      '/remember',
      '/export',
    ]);

    const patient = filterSlashCommands('/', 'Patient', true).map((c) => c.command);
    assert.deepEqual(patient, ['/help', '/remember', '/export']);
  });

  it('hides write commands except /export when write access is disabled', () => {
    const adminNoWrite = filterSlashCommands('/', 'Admin', false).map((c) => c.command);
    assert.deepEqual(adminNoWrite, ['/help', '/remember', '/export']);

    const doctorNoWrite = filterSlashCommands('/', 'Doctor', false).map((c) => c.command);
    assert.deepEqual(doctorNoWrite, ['/help', '/remember', '/export']);
  });

  it('filters by command prefix and label substring (with or without leading slash)', () => {
    const byPrefix = filterSlashCommands('/reg', 'FrontDesk', true).map((c) => c.command);
    assert.deepEqual(byPrefix, ['/register-patient']);

    const byLabelNoSlash = filterSlashCommands('payroll', 'Admin', true).map((c) => c.command);
    assert.deepEqual(byLabelNoSlash, ['/set-payroll']);

    const noneForDoctor = filterSlashCommands('payroll', 'Doctor', true);
    assert.deepEqual(noneForDoctor, []);
  });
});

describe('formatters', () => {
  it('formats ISO dates and falls back gracefully on invalid inputs', () => {
    assert.equal(formatEditorialDate('2026-03-15'), 'Mar 15, 2026');
    assert.equal(formatEditorialDate('not-a-date'), 'not-a-date');
    assert.equal(formatWeekdayShort('2026-03-15'), '15 Sun');
    assert.equal(formatWeekdayShort('invalid'), 'invalid');
  });

  it('maps pre-auth statuses, urgency levels, and roles to expected tokens', () => {
    assert.equal(preAuthStatusInk('Approved'), 'text-[var(--status-approved)]');
    assert.equal(preAuthStatusInk('Denied'), 'text-[var(--status-denied)]');
    assert.equal(preAuthStatusInk('Under Review'), 'text-[var(--status-pending)]');
    assert.equal(preAuthStatusInk('More Info Required'), 'text-[var(--status-pending)]');
    assert.equal(preAuthStatusInk('Submitted'), 'text-[var(--ink-secondary)]');

    assert.equal(urgencyInk('Emergent'), 'text-[var(--status-denied)]');
    assert.equal(urgencyInk('Urgent'), 'text-[var(--status-pending)]');
    assert.equal(urgencyInk('Routine'), 'text-[var(--ink-secondary)]');

    assert.equal(ROLE_LABELS.Admin, 'Administrator');
    assert.equal(ROLE_LABELS.Doctor, 'Physician');
    assert.equal(ROLE_LABELS.FrontDesk, 'Front Desk');
    assert.equal(ROLE_LABELS.Patient, 'Patient');
  });

  it('applies smartTitleCase to names, addresses, small words, acronyms, and hyphens', () => {
    assert.equal(smartTitleCase(''), '');
    assert.equal(smartTitleCase('   '), '');
    assert.equal(smartTitleCase('  mary-jane   of   the   nw  '), 'Mary-Jane of the NW');
    assert.equal(smartTitleCase('dr. john de la cruz'), 'Dr. John de la Cruz');
    assert.equal(smartTitleCase('po box 42 usa'), 'PO BOX 42 USA');
    assert.equal(smartTitleCase('of mice and men'), 'Of Mice and Men');
  });
});

describe('fetchAllPages', () => {
  it('returns items from a single page without extra requests', async () => {
    const calls = [];
    const result = await fetchAllPages(async (page) => {
      calls.push(page);
      return { items: ['a', 'b'], totalPages: 1 };
    });

    assert.deepEqual(calls, [1]);
    assert.deepEqual(result, ['a', 'b']);
  });

  it('fetches remaining pages and concatenates in order', async () => {
    const pages = {
      1: { items: [1, 2], totalPages: 3 },
      2: { items: [3, 4], totalPages: 3 },
      3: { items: [5], totalPages: 3 },
    };
    const result = await fetchAllPages(async (page) => pages[page]);
    assert.deepEqual(result, [1, 2, 3, 4, 5]);
  });

  it('returns empty array cleanly when totalPages is 0', async () => {
    const result = await fetchAllPages(async () => ({ items: [], totalPages: 0 }));
    assert.deepEqual(result, []);
  });
});

describe('escapeCsvCell', () => {
  it('handles null, undefined, non-finite numbers, dates, booleans, and finite numbers', () => {
    assert.equal(escapeCsvCell(null), '');
    assert.equal(escapeCsvCell(undefined), '');
    assert.equal(escapeCsvCell(Number.NaN), '');
    assert.equal(escapeCsvCell(Number.POSITIVE_INFINITY), '');
    assert.equal(escapeCsvCell(Number.NEGATIVE_INFINITY), '');

    const validDate = new Date('2026-04-15T10:30:00.000Z');
    assert.equal(escapeCsvCell(validDate), '2026-04-15T10:30:00.000Z');
    assert.equal(escapeCsvCell(new Date('invalid')), '');

    assert.equal(escapeCsvCell(true), 'true');
    assert.equal(escapeCsvCell(false), 'false');

    assert.equal(escapeCsvCell(0), '0');
    assert.equal(escapeCsvCell(42), '42');
    assert.equal(escapeCsvCell(-123.45), '-123.45');
  });

  it('neutralizes spreadsheet formula injection prefixes', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(escapeCsvCell('+1+1'), "'+1+1");
    assert.equal(escapeCsvCell('-2-2'), "'-2-2");
    assert.equal(escapeCsvCell('@cmd'), "'@cmd");
    assert.equal(escapeCsvCell('\tindented'), "'\tindented");
    assert.equal(escapeCsvCell('\rleading'), '"\'\rleading"');
  });

  it('applies RFC 4180 quoting for commas, quotes, and newlines', () => {
    assert.equal(escapeCsvCell('plain value'), 'plain value');
    assert.equal(escapeCsvCell('₹1,25,000'), '"₹1,25,000"');
    assert.equal(escapeCsvCell('say "hello"'), '"say ""hello"""');
    assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');
    assert.equal(escapeCsvCell('line1\r\nline2'), '"line1\r\nline2"');
    assert.equal(escapeCsvCell('=1,2"3'), '"\'=1,2""3"');
  });
});

describe('copilotSettings', () => {
  it('returns defaults safely when window is undefined', () => {
    const loaded = loadCopilotSettings();
    assert.deepEqual(loaded, DEFAULT_COPILOT_SETTINGS);
    assert.notEqual(loaded, DEFAULT_COPILOT_SETTINGS);
  });

  it('normalizes corrupt, out-of-range, and partial stored settings and emits sync event', () => {
    const store = new Map();
    const events = [];
    const prevWindow = globalThis.window;

    globalThis.window = {
      localStorage: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
      },
      dispatchEvent: (event) => events.push(event),
    };

    try {
      store.set('smarterhealth.scopilot.settings.v1', '{not json');
      assert.deepEqual(loadCopilotSettings(), DEFAULT_COPILOT_SETTINGS);

      saveCopilotSettings({
        ...DEFAULT_COPILOT_SETTINGS,
        writeAccessEnabled: false,
        historyTurns: 999,
        responseStyle: 'verbose',
      });

      const reloaded = loadCopilotSettings();
      assert.equal(reloaded.writeAccessEnabled, false);
      assert.equal(reloaded.historyTurns, 40);
      assert.equal(reloaded.responseStyle, 'balanced');
      assert.equal(events.length, 1);
      assert.equal(events[0].type, 'smarterhealth:scopilot-settings-changed');
    } finally {
      if (prevWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = prevWindow;
      }
    }
  });
});
