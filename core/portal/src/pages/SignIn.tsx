import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Stack } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useSearchParams } from 'react-router-dom';
import { signInSchema, type SignInInput } from '../../server/authSchemas.ts';
import type { PublicLoginPage } from '../../server/platform/loginPageSchemas.ts';
import { api, type PublicUser } from '../api.ts';
import { safeNext, useAuth } from '../auth.tsx';
import { AuthShell, signInWords } from '../components/AuthShell.tsx';
import { AuthField, AuthLink, FieldLink, FormError, FormNote, PasswordField, SubmitButton } from '../components/login/fields.tsx';
import { submitError } from '../components/login/submitError.ts';

/** `base` and `page` come from an organization's own login page (OrgLogin.tsx); without them it is the standard one. */
export type AuthPageProps = Readonly<{ base?: string; page?: PublicLoginPage | null; notice?: ReactNode }>;

export function SignInPage({ base, page, notice }: AuthPageProps) {
  const { refresh } = useAuth();
  const [params] = useSearchParams();
  // Set by ResetPassword.tsx.
  const passwordChanged = (useLocation().state as { passwordChanged?: boolean } | null)?.passwordChanged === true;
  const next = params.get('next');
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : '';
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<PublicUser>('/auth/signin', { method: 'POST', body: values });
      const target = safeNext(next);
      // /sso is a server page that sends the person back to the portal they came from. An organization's page first
      // checks that they belong to it.
      if (target?.kind === 'server' && !base) {
        window.location.assign(target.to);
        return;
      }
      // Learn the role; the signed-in route then forwards to `next`, the organization or the home page.
      await refresh();
    } catch (error) {
      submitError(error, ['email', 'password'], setError, setFormError);
    }
  });

  return (
    <AuthShell page={page} notice={passwordChanged ? <Alert severity="success" role="status">Your password was changed. Sign in with the new one.</Alert> : notice} {...signInWords(page)}>
      <form onSubmit={(event) => { if (isSubmitting) event.preventDefault(); else void onSubmit(event); }} noValidate>
        <Stack spacing={3}>
          <FormError>{formError}</FormError>
          <AuthField label="Email" type="email" autoComplete="username" autoFocus inputProps={{ inputMode: 'email', autoCapitalize: 'none', spellCheck: false }} {...register('email')} error={errors.email?.message} />
          <PasswordField label="Password" autoComplete="current-password" {...register('password')} error={errors.password?.message} />
          <FieldLink><AuthLink to={base ? `${base}/forgot` : '/forgot-password'}>Forgot password?</AuthLink></FieldLink>
          <SubmitButton busy={isSubmitting} busyLabel="Signing in…" color={page?.brandColor}>Sign in</SubmitButton>
          {page?.showSignUp !== false && (
            <FormNote>Invited, but no account yet? <AuthLink to={`${base ?? ''}/signup${keepNext}`}>Create an account</AuthLink></FormNote>
          )}
        </Stack>
      </form>
    </AuthShell>
  );
}
