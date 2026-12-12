import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Link as MuiLink, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { signUpSchema, type SignUpInput } from '../../server/authSchemas.ts';
import { api, ApiError, type PublicUser } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { AuthShell } from '../components/AuthShell.tsx';

export function SignUpPage() {
  const { setUser } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      setUser(await api<PublicUser>('/auth/signup', { method: 'POST', body: values }));
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        for (const [field, message] of Object.entries(error.fields)) setError(field as keyof SignUpInput, { message });
      } else {
        setFormError(error instanceof Error ? error.message : 'Sign-up failed');
      }
    }
  });

  return (
    <AuthShell title="Create your account" subtitle="Sign up to manage standards, configuration and new apps.">
      <form onSubmit={(event) => void onSubmit(event)} noValidate>
        <Stack spacing={2}>
          {formError && <Alert severity="error">{formError}</Alert>}
          <TextField label="Full name" autoComplete="name" autoFocus {...register('name')} error={!!errors.name} helperText={errors.name?.message} />
          <TextField label="Email" type="email" autoComplete="email" {...register('email')} error={!!errors.email} helperText={errors.email?.message} />
          <TextField
            label="Password" type="password" autoComplete="new-password" {...register('password')}
            error={!!errors.password} helperText={errors.password?.message ?? 'At least 8 characters.'}
          />
          <Button type="submit" variant="contained" size="large" disabled={isSubmitting}>{isSubmitting ? 'Creating account…' : 'Create account'}</Button>
          <Typography color="text.secondary" sx={{ textAlign: 'center' }}>
            Already have an account? <MuiLink component={Link} to="/signin">Sign in</MuiLink>
          </Typography>
        </Stack>
      </form>
    </AuthShell>
  );
}
