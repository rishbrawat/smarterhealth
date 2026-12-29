import { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  ArrowRight,
  Building2,
  FileCheck2,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/apiClient';
import { ThemeModeSwitcher } from '../../shared/theme/ThemeContext';
import type { UserRole } from '../../shared/types/healthcare';
import { AlertBanner, SegmentedControl, TextField } from '../../shared/ui/Primitives';
import {
  loginSchema,
  registerUserSchema,
  type LoginFormValues,
  type RegisterUserFormValues,
} from '../../shared/validation/schemas';
import { useAuth } from './AuthContext';

const ROLE_SPEC: Record<UserRole, { index: string; label: string; scope: string }> = {
  FrontDesk: {
    index: '01',
    label: 'Front Desk',
    scope:
      'Dashboard statistics, manual and AI patient registration, patient demographics, and pre-authorization.',
  },
  Doctor: {
    index: '02',
    label: 'Doctor',
    scope: 'Patient demographic records lookup and clinical pre-authorization review.',
  },
  Admin: {
    index: '03',
    label: 'Admin',
    scope: 'Full front-desk access plus organization staff registry and role governance.',
  },
  Patient: {
    index: '04',
    label: 'Patient',
    scope: 'Personal registered demographics summary and payer authorization status.',
  },
};

const ROLE_ORDER: UserRole[] = ['FrontDesk', 'Doctor', 'Admin', 'Patient'];

const WORKFLOW_HIGHLIGHTS = [
  {
    icon: Sparkles,
    title: 'AI & Manual Intake',
    description: 'Onboard patients with guided forms or assisted document extraction.',
  },
  {
    icon: Users,
    title: 'Demographics',
    description: 'Keep patient records, contacts, and coverage details organized.',
  },
  {
    icon: FileCheck2,
    title: 'Pre-Authorization',
    description: 'Track insurance approvals, pending requests, and clinical reviews.',
  },
  {
    icon: UserCog,
    title: 'Staff & Payroll',
    description: 'Manage clinic teams, role-based access, and payroll workflows.',
  },
];

export function AuthScreen() {
  const { login, register: registerAccount } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const loginForm = useForm<LoginFormValues>({
    resolver: yupResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onTouched',
  });

  const registerForm = useForm<RegisterUserFormValues>({
    resolver: yupResolver(registerUserSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      role: 'FrontDesk',
      department: '',
    },
    mode: 'onTouched',
  });

  const selectedRole = registerForm.watch('role');

  useEffect(() => {
    let active = true;
    apiClient
      .getAuthStatus()
      .then((res) => {
        if (!active) return;
        setHasUsers(res.hasRegisteredUsers);
        setMode(res.hasRegisteredUsers ? 'login' : 'register');
      })
      .catch(() => {
        if (active) setHasUsers(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function onLoginSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      await login(values.email.trim(), values.password);
      toast.success('Signed in to SmarterHealth.');
    } catch (err: unknown) {
      setServerError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  }

  async function onRegisterSubmit(values: RegisterUserFormValues) {
    setServerError(null);
    try {
      await registerAccount({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
        role: values.role,
        department: values.department.trim() || undefined,
      });
      toast.success(`Account created for ${values.fullName.trim()}.`);
    } catch (err: unknown) {
      setServerError(err instanceof Error ? err.message : 'Unable to create account.');
    }
  }

  const submitting =
    mode === 'login' ? loginForm.formState.isSubmitting : registerForm.formState.isSubmitting;

  return (
    <div className="min-h-screen bg-[var(--canvas)] flex flex-col lg:flex-row">
      <div className="lg:w-[46%] xl:w-[44%] bg-[#123B2C] dark:bg-[#0D211A] border-b lg:border-b-0 lg:border-r border-white/10 text-[#F6F5F0] px-8 py-10 lg:px-14 lg:py-12 flex flex-col justify-between gap-10">
        <div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-white/10 border border-white/15 flex items-center justify-center">
                <Building2 className="w-4 h-4 text-[#D9EAE2]" />
              </div>
              <span className="font-[var(--font-display)] text-2xl font-medium tracking-tight text-white">
                SmarterHealth
              </span>
            </div>
          </div>

          <div className="mt-10 lg:mt-14 max-w-lg">
            <h1 className="text-3xl lg:text-[2.35rem] leading-[1.15] font-medium tracking-tight text-white">
              Smarter care operations for modern clinics.
            </h1>
            <p className="mt-4 text-sm lg:text-[15px] leading-relaxed text-[#C7D9D1]">
              One unified workspace for front-desk teams, clinicians, administrators, and
              patients to handle intake, pre-authorizations, and staff operations.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-xl">
            {WORKFLOW_HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="rounded-md bg-white/[0.06] border border-white/10 p-4 backdrop-blur-sm"
              >
                <div className="w-8 h-8 rounded-md bg-white/10 flex items-center justify-center text-[#E2F0E9]">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="mt-3 text-sm font-medium text-white">{title}</div>
                <p className="mt-1 text-xs leading-relaxed text-[#BFD3CA]">{description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A8C4B8]">
          <span>Role-based workspaces for Front Desk, Doctor, Admin &amp; Patient</span>
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 lg:px-12 lg:py-10">
        <div className="w-full max-w-[460px]">
          <div className="flex justify-end mb-2.5">
            <ThemeModeSwitcher compact />
          </div>

          <div className="w-full bg-[var(--surface)] border border-[var(--rule)] rounded-md p-5 sm:p-6">
            <h2 className="text-xl font-medium text-[var(--ink)]">
              {mode === 'login' ? 'Sign in to workspace' : 'Create staff or patient account'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {hasUsers === false && mode === 'register'
                ? 'No accounts exist yet. Register your first account to open SmarterHealth.'
                : mode === 'login'
                  ? 'Authenticate with your assigned credentials to enter your role workspace.'
                  : 'Select a role to provision a new account with scoped permissions.'}
            </p>

            <div className="mt-4">
            <SegmentedControl
              ariaLabel="Authentication mode"
              value={mode}
              onChange={(val) => {
                setMode(val);
                setServerError(null);
              }}
              options={[
                { value: 'login', label: 'Sign In' },
                { value: 'register', label: 'Create Account' },
              ]}
            />
          </div>

          {serverError && (
            <div className="mt-5">
              <AlertBanner
                tone="error"
                message={serverError}
                onDismiss={() => setServerError(null)}
              />
            </div>
          )}

          {mode === 'login' ? (
            <form
              key="login-form"
              noValidate
              onSubmit={loginForm.handleSubmit(onLoginSubmit)}
              className="mt-4 space-y-3"
            >
              <TextField
                id="auth-login-email"
                label="Email Address"
                type="email"
                required
                maxLength={256}
                autoComplete="email"
                placeholder="name@hospital.org"
                error={loginForm.formState.errors.email?.message}
                {...loginForm.register('email')}
              />

              <TextField
                id="auth-login-password"
                label="Password"
                type="password"
                required
                maxLength={128}
                autoComplete="current-password"
                placeholder="Enter password"
                error={loginForm.formState.errors.password?.message}
                {...loginForm.register('password')}
              />

              <button
                type="submit"
                disabled={submitting}
                className="mt-3 w-full h-11 px-4 flex items-center justify-center gap-2 text-sm font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm transition-colors whitespace-nowrap"
              >
                <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form
              key="register-form"
              noValidate
              onSubmit={registerForm.handleSubmit(onRegisterSubmit)}
              className="mt-4 space-y-3"
            >
              <TextField
                id="auth-fullname"
                label="Full Name"
                type="text"
                required
                maxLength={150}
                placeholder="Enter full name"
                error={registerForm.formState.errors.fullName?.message}
                {...registerForm.register('fullName')}
              />

              <TextField
                id="auth-register-email"
                label="Email Address"
                type="email"
                required
                maxLength={256}
                autoComplete="email"
                placeholder="name@hospital.org"
                error={registerForm.formState.errors.email?.message}
                {...registerForm.register('email')}
              />

              <TextField
                id="auth-register-password"
                label="Password"
                type="password"
                required
                maxLength={128}
                autoComplete="new-password"
                placeholder="Min 8 chars, upper, lower & number"
                error={registerForm.formState.errors.password?.message}
                {...registerForm.register('password')}
              />

              <div>
                <span className="block text-xs font-medium text-[var(--ink-secondary)]">
                  Assigned Role
                </span>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {ROLE_ORDER.map((r) => {
                    const active = selectedRole === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          registerForm.setValue('role', r, { shouldValidate: true })
                        }
                        className={`px-3 py-2 text-left text-xs font-medium rounded-sm border transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--accent)]'
                            : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--rule-strong)]'
                        }`}
                      >
                        <span className="font-mono text-[10px] mr-1.5 opacity-70">
                          {ROLE_SPEC[r].index}
                        </span>
                        {ROLE_SPEC[r].label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                  {ROLE_SPEC[selectedRole].scope}
                </p>
                {registerForm.formState.errors.role?.message && (
                  <p role="alert" className="mt-1 text-xs text-[var(--status-denied)]">
                    {registerForm.formState.errors.role.message}
                  </p>
                )}
              </div>

              <TextField
                id="auth-department"
                label="Department / Unit (Optional)"
                type="text"
                maxLength={100}
                placeholder="e.g. Outpatient Admissions"
                error={registerForm.formState.errors.department?.message}
                {...registerForm.register('department')}
              />

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full h-10 px-4 flex items-center justify-center gap-2 text-sm font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm transition-colors whitespace-nowrap"
              >
                <span>{submitting ? 'Creating account...' : 'Create Account & Continue'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <div className="mt-4 pt-3.5 border-t border-[var(--rule)] flex items-start gap-2.5 text-[11px] leading-snug text-[var(--ink-muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <span>
              Credentials are salted and hashed server-side. Session tokens stay in memory and
              every API route enforces role authorization.
            </span>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
