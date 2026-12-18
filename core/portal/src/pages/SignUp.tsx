import { zodResolver } from '@hookform/resolvers/zod';
import { Stack } from '@mui/material';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { signUpSchema, type SignUpInput } from '../../server/authSchemas.ts';
import { api, type PublicUser } from '../api.ts';
import { safeNext, useAuth } from '../auth.tsx';
import { AuthShell } from '../components/AuthShell.tsx';
import { AuthField, AuthLink, FormError, FormNote, PasswordField, SubmitButton } from '../components/login/fields.tsx';
import { submitError } from '../components/login/submitError.ts';
import type { AuthPageProps } from './SignIn.tsx';

export function SignUpPage({ base, page, notice }: AuthPageProps) {
  const { refresh } = useAuth();
  const [params] = useSearchParams();
  const next = params.get('next');
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : '';
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: '', email: '', password: '' },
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
      submitError(error, ['name', 'email', 'password'], setError, setFormError);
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
          <SubmitButton busy={isSubmitting} busyLabel="Creating account…" color={page?.brandColor}>Create account</SubmitButton>
          <FormNote>Already have an account? <AuthLink to={`${base ?? '/signin'}${keepNext}`}>Sign in</AuthLink></FormNote>
        </Stack>
      </form>
    </AuthShell>
  );
}
