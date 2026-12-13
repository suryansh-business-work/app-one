import type { IntegrationDef } from './types.ts';

/** The default Claude model apps use when none is chosen. */
export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

const MODEL_HELP = 'Model ID the app’s server calls. Test connection checks that the key can use it.';

/** Model providers an app's server calls. Keys never ship to browsers or phones. */
export const AI_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'openai', name: 'OpenAI', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'GPT models through the OpenAI API.',
    docsUrl: 'https://platform.openai.com/docs/api-reference/authentication', brand: { color: '#10A37F', monogram: 'OA' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^sk-[A-Za-z0-9_-]{20,}$`, patternMessage: 'OpenAI keys start with sk-', help: 'platform.openai.com → API keys. A project key is best.', envVar: 'OPENAI_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[A-Za-z0-9._:-]{2,80}$`, help: MODEL_HELP, envVar: 'OPENAI_MODEL' },
      { key: 'organization', label: 'Organization ID', type: 'text', pattern: '^org-[A-Za-z0-9]{10,}$', help: 'Optional, for keys that belong to several organizations.', envVar: 'OPENAI_ORG_ID' },
    ],
  },
  {
    id: 'anthropic', name: 'Anthropic', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Claude models through the Claude API.',
    docsUrl: 'https://docs.claude.com/en/api/overview', brand: { color: '#D97757', monogram: 'AN' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^sk-ant-[A-Za-z0-9_-]{20,}$`, patternMessage: 'Claude API keys start with sk-ant-', help: 'Claude Console → Settings → API keys.', envVar: 'ANTHROPIC_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', required: true, defaultValue: ANTHROPIC_DEFAULT_MODEL, pattern: '^claude-[a-z0-9.-]{2,60}$', patternMessage: 'Claude model IDs start with claude-', help: MODEL_HELP, envVar: 'ANTHROPIC_MODEL' },
    ],
  },
  {
    id: 'gemini', name: 'Google Gemini', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Gemini models through the Gemini API.',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/api-key', brand: { color: '#4285F4', monogram: 'GE' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^AIza[0-9A-Za-z_-]{35}$`, patternMessage: 'Gemini API keys start with AIza', help: 'Google AI Studio → Get API key.', envVar: 'GEMINI_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^(models/)?[a-z0-9.-]{2,80}$`, help: MODEL_HELP, envVar: 'GEMINI_MODEL' },
    ],
  },
  {
    id: 'deepseek', name: 'DeepSeek', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'DeepSeek models through its OpenAI-compatible API.',
    docsUrl: 'https://api-docs.deepseek.com/', brand: { color: '#4D6BFE', monogram: 'DS' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^sk-[A-Za-z0-9]{20,}$`, patternMessage: 'DeepSeek keys start with sk-', help: 'platform.deepseek.com → API keys.', envVar: 'DEEPSEEK_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[A-Za-z0-9._-]{2,80}$`, help: MODEL_HELP, envVar: 'DEEPSEEK_MODEL' },
    ],
  },
  {
    id: 'mistral', name: 'Mistral AI', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Mistral models through La Plateforme.',
    docsUrl: 'https://docs.mistral.ai/api/', brand: { color: '#FA520F', monogram: 'MI' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9]{32}$', help: 'console.mistral.ai → API keys.', envVar: 'MISTRAL_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[A-Za-z0-9._-]{2,80}$`, help: MODEL_HELP, envVar: 'MISTRAL_MODEL' },
    ],
  },
  {
    id: 'groq', name: 'Groq', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Fast open models through GroqCloud’s OpenAI-compatible API.',
    docsUrl: 'https://console.groq.com/docs/api-reference', brand: { color: '#F55036', monogram: 'GQ' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^gsk_[A-Za-z0-9]{20,}$`, patternMessage: 'Groq keys start with gsk_', help: 'console.groq.com → API keys.', envVar: 'GROQ_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[A-Za-z0-9._/-]{2,80}$`, help: MODEL_HELP, envVar: 'GROQ_MODEL' },
    ],
  },
  {
    id: 'xai', name: 'xAI', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Grok models through the xAI API.',
    docsUrl: 'https://docs.x.ai/docs/api-reference', brand: { color: '#000000', monogram: 'xA' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^xai-[A-Za-z0-9]{20,}$`, patternMessage: 'xAI keys start with xai-', help: 'console.x.ai → API keys.', envVar: 'XAI_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[A-Za-z0-9._-]{2,80}$`, help: MODEL_HELP, envVar: 'XAI_MODEL' },
    ],
  },
  {
    id: 'openrouter', name: 'OpenRouter', slot: 'ai', scopes: ['global', 'app'], envScoped: true,
    description: 'Many providers’ models behind one OpenAI-compatible API and bill.',
    docsUrl: 'https://openrouter.ai/docs/api-reference/authentication', brand: { color: '#6566F1', monogram: 'OR' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^sk-or-[A-Za-z0-9_-]{20,}$`, patternMessage: 'OpenRouter keys start with sk-or-', help: 'openrouter.ai → Keys.', envVar: 'OPENROUTER_API_KEY' },
      { key: 'model', label: 'Model', type: 'text', pattern: String.raw`^[a-z0-9._-]+/[A-Za-z0-9._:-]+$`, patternMessage: 'Use vendor/model, for example anthropic/claude-opus-5.5', help: MODEL_HELP, envVar: 'OPENROUTER_MODEL' },
    ],
  },
];
