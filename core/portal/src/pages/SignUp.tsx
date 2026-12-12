import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Link as MuiLink, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { signUpSchema, type SignUpInput } from '../../server/authSchemas.ts';
import { api, ApiError, type PublicUser } from '../api.ts';
import { safeNext, useAuth } from '../auth.tsx';
import { AuthShell } from '../components/AuthShell.tsx';

export function SignUpPage() {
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
      // /sso is a server page that sends the person back to the portal they came from.
      if (target?.kind === 'server') {
        window.location.assign(target.to);
        return;
      }
      // Learn the role; the signed-in /signup route then forwards to `next` or the home page.
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        for (const [field, message] of Object.entries(error.fields)) setError(field as keyof SignUpInput, { message });
      } else {
        setFormError(error instanceof Error ? error.message : 'Sign-up failed');
      }
    }
  });

  return (
    <AuthShell title="Create your account" subtitle="Use the email your organization invited. You will see its portals after signing up.">
      <form onSubmit={(event) => void onSubmit(event)} noValidate>
        <Stack spacing={1.5}>
          {formError && <Alert severity="error">{formError}</Alert>}
          <TextField label="Full name" autoComplete="name" autoFocus {...register('name')} error={!!errors.name} helperText={errors.name?.message} />
          <TextField label="Email" type="email" autoComplete="email" {...register('email')} error={!!errors.email} helperText={errors.email?.message} />
          <TextField
            label="Password" type="password" autoComplete="new-password" {...register('password')}
            error={!!errors.password} helperText={errors.password?.message ?? 'At least 8 characters.'}
          />
          <Button type="submit" variant="contained" disabled={isSubmitting}>{isSubmitting ? 'Creating account…' : 'Create account'}</Button>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
            Already have an account? <MuiLink component={Link} to={`/signin${keepNext}`}>Sign in</MuiLink>
          </Typography>
        </Stack>
      </form>
    </AuthShell>
  );
}
