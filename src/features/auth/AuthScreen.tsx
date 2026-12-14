import { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import { ArrowRight, ShieldCheck } from 'lucide-react';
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
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[var(--canvas)] flex flex-col lg:flex-row">
      <div className="lg:w-[46%] lg:h-full bg-[#123B2C] dark:bg-[#0D211A] border-b lg:border-b-0 lg:border-r border-white/10 text-[#F6F5F0] px-8 py-8 lg:px-12 lg:py-10 flex flex-col justify-between">
        <div>
          <div className="font-[var(--font-display)] text-2xl font-medium tracking-tight text-white">
            SmarterHealth
          </div>

          <div className="mt-8 max-w-md">
            <h1 className="text-2xl lg:text-[2.15rem] leading-[1.15] font-medium tracking-tight text-white">
              Structured clinical registration and front-desk operations.
            </h1>
            <p className="mt-3.5 text-sm leading-relaxed text-[#C7D9D1]">
              Register patients manually or with AI-assisted extraction, maintain complete patient
              demographics, and manage insurance pre-authorizations under role-based access control.
            </p>
          </div>
        </div>

        <div className="mt-6 pt-5 border-t border-white/15">
          <div className="text-xs font-mono text-[#9CB8AC]">Role Permission Matrix</div>
          <div className="mt-3 divide-y divide-white/12">
            {ROLE_ORDER.map((r) => (
              <div key={r} className="py-2 first:pt-0 last:pb-0 flex items-baseline gap-4">
                <span className="font-mono text-xs text-[#9CB8AC] shrink-0">
                  {ROLE_SPEC[r].index}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-white">{ROLE_SPEC[r].label}</div>
                  <p className="mt-0.5 text-xs leading-snug text-[#BFD3CA]">
                    {ROLE_SPEC[r].scope}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 lg:h-full lg:overflow-y-auto flex flex-col items-center px-6 py-4 lg:px-12">
        <div className="w-full max-w-[460px] my-auto">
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
                autoComplete="email"
                placeholder="name@hospital.org"
                error={loginForm.formState.errors.email?.message}
                {...loginForm.register('email')}
              />

              <TextField
                id="auth-login-password"
                label="Password"
                type="password"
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
                placeholder="Enter full name"
                error={registerForm.formState.errors.fullName?.message}
                {...registerForm.register('fullName')}
              />

              <TextField
                id="auth-register-email"
                label="Email Address"
                type="email"
                autoComplete="email"
                placeholder="name@hospital.org"
                error={registerForm.formState.errors.email?.message}
                {...registerForm.register('email')}
              />

              <TextField
                id="auth-register-password"
                label="Password"
                type="password"
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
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
