import type { UserRole } from '../../../shared/types/healthcare';

export interface SlashCommandDef {
  command: string;
  label: string;
  description: string;
  usage: string;
  template: string;
  scope: UserRole[];
  isWrite: boolean;
}

const ALL_ROLES: UserRole[] = ['Admin', 'Doctor', 'FrontDesk', 'Patient'];
const ADMIN_ONLY: UserRole[] = ['Admin'];
const ADMIN_FRONT_DESK: UserRole[] = ['Admin', 'FrontDesk'];
const STAFF_ROLES: UserRole[] = ['Admin', 'Doctor', 'FrontDesk'];

export const SLASH_COMMANDS: SlashCommandDef[] = [
  {
    command: '/help',
    label: 'Help',
    description: 'Show available slash commands for your role.',
    usage: '/help',
    template: '/help',
    scope: ALL_ROLES,
    isWrite: false,
  },
  {
    command: '/add-employee',
    label: 'Add Employee',
    description: 'Propose creating a new HRMS employee record.',
    usage: 'name="..." dept="Nursing" role="Staff" shift="Day" gross=6500',
    template: '/add-employee name="" dept="Nursing" role="Staff" shift="Day" gross=6500',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/register-patient',
    label: 'Register Patient',
    description: 'Propose registering a new patient chart.',
    usage: 'firstName="..." lastName="..." dob="1990-01-01" gender="Female" phone="..." address="..." city="..." state="..." postal="..."',
    template: '/register-patient firstName="" lastName="" dob="1990-01-01" gender="Female" phone="" address="" city="" state="" postal=""',
    scope: ADMIN_FRONT_DESK,
    isWrite: true,
  },
  {
    command: '/update-patient',
    label: 'Update Patient',
    description: 'Propose updating an existing patient record.',
    usage: 'patientId="..." ...',
    template: '/update-patient patientId="" ',
    scope: ADMIN_FRONT_DESK,
    isWrite: true,
  },
  {
    command: '/create-preauth',
    label: 'Create Pre-Auth',
    description: 'Propose a new insurance pre-authorization request.',
    usage: 'patientId="..." insurer="..." policy="..." physician="..." facility="..." icd="..." icdDesc="..." cpt="..." cptDesc="..." date="..." justification="..."',
    template: '/create-preauth patientId="" insurer="" policy="" physician="" facility="" icd="" icdDesc="" cpt="" cptDesc="" date="YYYY-MM-DD" justification=""',
    scope: ADMIN_FRONT_DESK,
    isWrite: true,
  },
  {
    command: '/update-preauth',
    label: 'Update Pre-Auth',
    description: 'Propose updating a pre-authorization status.',
    usage: 'preAuthId="..." status="Approved" code="..." notes="..."',
    template: '/update-preauth preAuthId="" status="Approved" code="" notes=""',
    scope: STAFF_ROLES,
    isWrite: true,
  },
  {
    command: '/mark-attendance',
    label: 'Mark Attendance',
    description: 'Propose recording or updating staff attendance.',
    usage: 'empId="E101" date="YYYY-MM-DD" status="P"',
    template: '/mark-attendance empId="E101" date="YYYY-MM-DD" status="P"',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/apply-leave',
    label: 'Apply Leave',
    description: 'Propose submitting an HRMS leave request.',
    usage: 'empId="E101" type="Casual" from="YYYY-MM-DD" to="YYYY-MM-DD" reason="..."',
    template: '/apply-leave empId="E101" type="Casual" from="YYYY-MM-DD" to="YYYY-MM-DD" reason=""',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/decide-leave',
    label: 'Decide Leave',
    description: 'Propose approving or rejecting a leave request.',
    usage: 'leaveId=1 approved=true',
    template: '/decide-leave leaveId=1 approved=true',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/set-payroll',
    label: 'Set Payroll Status',
    description: 'Propose updating payroll workflow status for a month.',
    usage: 'month="YYYY-MM" status="locked"',
    template: '/set-payroll month="YYYY-MM" status="locked"',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/register-user',
    label: 'Register User',
    description: 'Propose provisioning a new SmarterHealth login account.',
    usage: 'fullName="..." email="..." password="..." role="Doctor" dept="..."',
    template: '/register-user fullName="" email="" password="" role="Doctor" dept=""',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/set-user-role',
    label: 'Set User Role',
    description: 'Propose changing an existing user’s role or department.',
    usage: 'email="..." role="Doctor" dept="..."',
    template: '/set-user-role email="" role="Doctor" dept=""',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/set-user-status',
    label: 'Set User Status',
    description: 'Propose activating or deactivating an existing user account.',
    usage: 'email="..." active=false',
    template: '/set-user-status email="" active=false',
    scope: ADMIN_ONLY,
    isWrite: true,
  },
  {
    command: '/remember',
    label: 'Remember',
    description: 'Save a preference or note to Scopilot memory.',
    usage: 'category="preference" content="..."',
    template: '/remember category="preference" content=""',
    scope: ALL_ROLES,
    isWrite: false,
  },
  {
    command: '/export',
    label: 'Export Dataset',
    description: 'Prepare a PDF, Excel (XLSX), CSV, or JSON export of permitted records.',
    usage: 'dataset="patients" format="pdf"',
    template: '/export dataset="patients" format="pdf"',
    scope: ALL_ROLES,
    isWrite: true,
  },
];

/**
 * Returns true when the composer text looks like an in-progress slash command token
 * (starts with `/` and does not yet contain whitespace).
 */
export function isSlashCommandQuery(input: string): boolean {
  return /^\/[^\s]*$/.test(input);
}

/**
 * Filters slash commands by role, write access toggle, and the typed `/prefix`.
 */
export function filterSlashCommands(
  query: string,
  role: UserRole,
  writeAccessEnabled: boolean
): SlashCommandDef[] {
  const normalized = query.trim().toLowerCase();
  const token = normalized.startsWith('/') ? normalized : `/${normalized}`;

  return SLASH_COMMANDS.filter((cmd) => {
    if (!cmd.scope.includes(role)) {
      return false;
    }
    // Allow /export for Patient (permitted in CopilotActionCatalog) and all non-write commands.
    // Hide other write commands when write access is turned off.
    if (cmd.isWrite && !writeAccessEnabled && cmd.command !== '/export') {
      return false;
    }
    if (token === '/') {
      return true;
    }
    return (
      cmd.command.toLowerCase().startsWith(token) ||
      cmd.label.toLowerCase().includes(token.slice(1))
    );
  });
}
