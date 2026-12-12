import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Link as MuiLink, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { signInSchema, type SignInInput } from '../../server/authSchemas.ts';
import { api, ApiError, type PublicUser } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { AuthShell } from '../components/AuthShell.tsx';

export function SignInPage() {
  const { setUser } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      setUser(await api<PublicUser>('/auth/signin', { method: 'POST', body: values }));
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        for (const [field, message] of Object.entries(error.fields)) setError(field as keyof SignInInput, { message });
      } else {
        setFormError(error instanceof Error ? error.message : 'Sign-in failed');
      }
    }
  });

  return (
    <AuthShell title="Sign in" subtitle="Welcome back. Sign in to manage standards and create apps.">
      <form onSubmit={(event) => void onSubmit(event)} noValidate>
        <Stack spacing={2}>
          {formError && <Alert severity="error">{formError}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" autoFocus {...register('email')} error={!!errors.email} helperText={errors.email?.message} />
          <TextField label="Password" type="password" autoComplete="current-password" {...register('password')} error={!!errors.password} helperText={errors.password?.message} />
          <Button type="submit" variant="contained" size="large" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</Button>
          <Typography color="text.secondary" sx={{ textAlign: 'center' }}>
            New here? <MuiLink component={Link} to="/signup">Create an account</MuiLink>
          </Typography>
        </Stack>
      </form>
    </AuthShell>
  );
}
