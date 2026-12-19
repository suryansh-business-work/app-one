import { zodResolver } from '@hookform/resolvers/zod';
import { Stack } from '@mui/material';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { signUpSchema, type SignUpInput } from '../../server/authSchemas.ts';
import { api, ApiError, useApi, type PublicUser } from '../api.ts';
import { safeNext, useAuth } from '../auth.tsx';
import { AuthShell } from '../components/AuthShell.tsx';
import { AuthField, AuthLink, FormError, FormNote, PasswordField, SubmitButton } from '../components/login/fields.tsx';
import { submitError } from '../components/login/submitError.ts';
import { Terms } from '../components/profile/PrivacyTab.tsx';
import type { AuthPageProps } from './SignIn.tsx';

export function SignUpPage({ base, page, notice }: AuthPageProps) {
  const { refresh } = useAuth();
  const [params] = useSearchParams();
  const next = params.get('next');
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : '';
  const [formError, setFormError] = useState<string | null>(null);
  const { data: rules } = useApi<{ minAge: number; termsUrl: string; privacyUrl: string }>('/auth/signup-rules');
  // An organization can ask for an age of its own; the server says so once it knows the email.
  const [asksAge, setAsksAge] = useState(false);
  const showAge = asksAge || (rules?.minAge ?? 0) > 0;
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: '', email: '', password: '', dob: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api<PublicUser>('/auth/signup', { method: 'POST', body: values });
      const target = safeNext(next);
      // The same as after signing in (SignIn.tsx).
      if (target?.kind === 'server' && !base) {
        window.location.assign(target.to);
        return;
      }
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.fields.dob) setAsksAge(true);
      submitError(error, ['name', 'email', 'password', 'dob'], setError, setFormError);
    }
  });

  return (
    <AuthShell
      page={page} notice={notice} title="Create your account"
      subtitle={`Use the email ${page?.name ?? 'your organization'} invited. You will see ${page ? 'the' : 'its'} portals after signing up.`}
    >
      <form onSubmit={(event) => { if (isSubmitting) event.preventDefault(); else void onSubmit(event); }} noValidate>
        <Stack spacing={3}>
          <FormError>{formError}</FormError>
          <AuthField label="Full name" autoComplete="name" autoFocus {...register('name')} error={errors.name?.message} />
          <AuthField label="Email" type="email" autoComplete="username" inputProps={{ inputMode: 'email', autoCapitalize: 'none', spellCheck: false }} {...register('email')} error={errors.email?.message} />
          <PasswordField label="Password" autoComplete="new-password" {...register('password')} error={errors.password?.message} hint="At least 8 characters." />
          {showAge && <AuthField label="Date of birth" type="date" autoComplete="bday" {...register('dob')} error={errors.dob?.message} hint={rules?.minAge ? `You must be at least ${rules.minAge}.` : 'This organization has a minimum age.'} />}
          {(rules?.termsUrl || rules?.privacyUrl) && <FormNote>By creating an account you agree to the <Terms termsUrl={rules.termsUrl} privacyUrl={rules.privacyUrl} />.</FormNote>}
          <SubmitButton busy={isSubmitting} busyLabel="Creating account…" color={page?.brandColor}>Create account</SubmitButton>
          <FormNote>Already have an account? <AuthLink to={`${base ?? '/signin'}${keepNext}`}>Sign in</AuthLink></FormNote>
        </Stack>
      </form>
    </AuthShell>
  );
}
