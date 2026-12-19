import { Alert, Button, Link, Stack, Typography } from '@mui/material';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm } from 'react-hook-form';
import { forms } from '../../shared/commands.ts';
import { textOn } from '../../shared/contrast.ts';
import { supportLabel, supportTarget } from '../../shared/links.ts';
import { t } from '../../shared/texts.ts';
import { useAction, useApp, useCall } from '../bridge.tsx';
import { Field, useSubmit } from '../kit/form.tsx';
import { ErrorLine } from '../kit/layout.tsx';
import { LoginFrame } from './LoginFrame.tsx';
import { Pairing } from './Pairing.tsx';

/** For people who are not signed in: the organization's look, one button, and then the code to compare. */
export function SignInPage() {
  const { look, pairing, signedOut, keyStore } = useApp();
  const title = look?.heading || (look?.name ? t('signIn.titleOrg', { name: look.name }) : t('signIn.title'));
  return (
    <LoginFrame look={look} title={pairing ? t('pair.title') : title} text={pairing ? t('pair.text') : look?.text || t('signIn.text')} footer={<Support support={look?.support ?? ''} />}>
      {pairing ? <Pairing pairing={pairing} /> : (
        <Stack spacing={3}>
          {signedOut !== null && <Alert severity="warning"><strong>{t('signIn.ended')}.</strong> {signedOut} {t('signIn.kept')}</Alert>}
          <Start color={look?.brandColor ?? null} />
          {!keyStore && <Alert severity="info">{t('signIn.noKeyStore')}</Alert>}
          <OrganizationLink key={look?.link ?? ''} link={look?.link ?? ''} />
        </Stack>
      )}
    </LoginFrame>
  );
}

function Start({ color }: Readonly<{ color: string | null }>) {
  const call = useCall();
  const { busy, error, run } = useAction();
  const own = color ? { backgroundColor: color, color: textOn(color), '&:hover': { backgroundColor: `color-mix(in oklab, ${color}, black 12%)`, color: textOn(color) } } : {};
  return (
    <Stack spacing={1}>
      <Button variant="contained" size="large" fullWidth loading={busy} sx={own} onClick={() => void run(() => call('signIn.start'))}>{t('signIn.button')}</Button>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('signIn.hint')}</Typography>
      <ErrorLine text={error} />
    </Stack>
  );
}

/** Shows an organization's own login page. The link is never needed to sign in. */
function OrganizationLink({ link }: Readonly<{ link: string }>) {
  const call = useCall();
  const form = useForm({ resolver: yupResolver(forms.link()), defaultValues: { link }, mode: 'onTouched' });
  const { onSubmit, error, busy } = useSubmit(form, (values) => call('look.find', values));
  const { busy: clearing, error: failed, run } = useAction();
  return (
    <Stack component="form" noValidate spacing={1.5} onSubmit={(event) => void onSubmit(event)}>
      <Field form={form} name="link" label={t('signIn.link')} hint={t('signIn.linkHint')} autoComplete="off" input={{ autoCapitalize: 'none', spellCheck: 'false' }} />
      <ErrorLine text={error ?? failed} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" loading={busy}>{t('signIn.linkShow')}</Button>
        {link && <Button variant="text" loading={clearing} onClick={() => void run(() => call('look.find', { link: '' }))}>{t('signIn.linkClear')}</Button>}
      </Stack>
    </Stack>
  );
}

function Support({ support }: Readonly<{ support: string }>) {
  const call = useCall();
  if (!support) return <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('signIn.supportNone')}</Typography>;
  return (
    <Typography variant="body2" component="div" sx={{ color: 'text.secondary' }}>
      {t('signIn.support')}{' '}
      {supportTarget(support)
        ? <Link component="button" type="button" variant="body2" sx={{ minHeight: 24, verticalAlign: 'baseline' }} onClick={() => void call('open', { what: 'support' }).catch(() => {})}>{supportLabel(support)}</Link>
        : supportLabel(support)}
    </Typography>
  );
}
