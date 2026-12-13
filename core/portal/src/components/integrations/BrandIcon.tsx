import { Box } from '@mui/material';
import {
  siAnthropic, siAppstore, siBitbucket, siBrevo, siBunnydotnet, siCloudflare, siCloudinary, siDeepseek, siDigitalocean, siDiscord, siExpo, siFacebook,
  siGithub, siGitlab, siGmail, siGodaddy, siGoogleanalytics, siGooglegemini, siGooglemaps, siGoogleplay, siHere, siHostinger, siInstagram, siMailgun,
  siMapbox, siMaptiler, siMistralai, siMixpanel, siMongodb, siOpenrouter, siPlausibleanalytics, siPosthog, siResend, siTelegram, siThreads, siTomtom,
  siWhatsapp, siX, siYoutube, type SimpleIcon,
} from 'simple-icons';
import type { IntegrationDef } from '../../../server/catalog/index.ts';

/** Brand marks from simple-icons (CC0) where available; other services get a monogram in their brand colour. */
const ICONS: Record<string, SimpleIcon> = {
  apple: siAppstore, google: siGoogleplay, expo: siExpo, github: siGithub, cloudflare: siCloudflare,
  'google-maps': siGooglemaps, 'google-analytics': siGoogleanalytics, facebook: siFacebook, instagram: siInstagram, threads: siThreads,
  'bunny-storage': siBunnydotnet, cloudinary: siCloudinary, gitlab: siGitlab, bitbucket: siBitbucket, discord: siDiscord, telegram: siTelegram,
  gmail: siGmail, resend: siResend, mailgun: siMailgun, brevo: siBrevo, 'meta-whatsapp': siWhatsapp, mapbox: siMapbox, maptiler: siMaptiler,
  here: siHere, tomtom: siTomtom, youtube: siYoutube, x: siX, hostinger: siHostinger, godaddy: siGodaddy, digitalocean: siDigitalocean,
  mixpanel: siMixpanel, posthog: siPosthog, plausible: siPlausibleanalytics, anthropic: siAnthropic, gemini: siGooglegemini, deepseek: siDeepseek,
  mistral: siMistralai, openrouter: siOpenrouter, mongodb: siMongodb,
};

export function BrandIcon({ def, size = 40 }: Readonly<{ def: IntegrationDef; size?: number }>) {
  const icon = ICONS[def.id];
  return (
    <Box
      aria-hidden
      sx={{
        width: size, height: size, borderRadius: 1, flexShrink: 0, display: 'grid', placeItems: 'center',
        bgcolor: icon ? '#FFFFFF' : def.brand.color, border: 1, borderColor: 'divider',
        color: '#FFFFFF', fontWeight: 800, fontSize: size * (def.brand.monogram.length > 2 ? 0.28 : 0.36), letterSpacing: '-0.02em',
      }}
    >
      {icon ? (
        <svg role="img" viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill={`#${icon.hex}`}>
          <path d={icon.path} />
        </svg>
      ) : (
        def.brand.monogram
      )}
    </Box>
  );
}
