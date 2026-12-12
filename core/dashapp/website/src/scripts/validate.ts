// Inline form validation: the same limits and messages as the API (core/dashapp/server/src/leads.rs), checked in
// the browser so visitors see a problem beside the field before they send. The API still validates everything.

export interface Rule {
  /** Shown when a required field is empty. */
  required?: string;
  min?: number;
  max?: number;
  email?: boolean;
  /** Earliest allowed date (YYYY-MM-DD) for date fields. */
  minDate?: string;
  /** Shown when the value is present but breaks a limit. */
  message: string;
}

export type Rules = Record<string, Rule>;

export interface FieldError {
  field: string;
  message: string;
}

// The address shape the server accepts in practice: one @, no spaces, a dot in the domain.
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** The error for one value, or '' when it is fine. Values are trimmed, as the server does. */
export function checkField(rule: Rule, raw: string): string {
  const value = raw.trim();
  if (!value) return rule.required ?? '';
  if (rule.min !== undefined && value.length < rule.min) return rule.message;
  if (rule.max !== undefined && value.length > rule.max) return rule.message;
  if (rule.email && !EMAIL.test(value)) return rule.message;
  if (rule.minDate && value < rule.minDate) return rule.message;
  return '';
}

/** Every field error in the form, in the order the rules list them. */
export function checkForm(rules: Rules, data: FormData): FieldError[] {
  return Object.entries(rules).flatMap(([field, rule]) => {
    const v = data.get(field);
    const message = checkField(rule, typeof v === 'string' ? v : '');
    return message ? [{ field, message }] : [];
  });
}

const NAME: Rule = { required: 'Enter your name.', min: 2, max: 100, message: 'Enter your name (2 to 100 characters).' };
const EMAIL_RULE: Rule = { required: 'Enter your work email.', email: true, max: 254, message: 'Enter a valid email address.' };
const COMPANY: Rule = { max: 120, message: 'Company must be 120 characters or fewer.' };

export const CONTACT_RULES: Rules = {
  name: NAME,
  email: EMAIL_RULE,
  company: COMPANY,
  message: { required: 'Tell us what you want to build.', min: 10, max: 3500, message: 'Write a message of 10 to 3500 characters.' },
};

/** The consultation form; `today` (YYYY-MM-DD) keeps the preferred date from being in the past. */
export function bookingRules(today: string): Rules {
  return {
    name: NAME,
    email: EMAIL_RULE,
    company: COMPANY,
    date: { minDate: today, message: 'Choose today or a later date.' },
    timezone: { max: 60, message: 'Keep the time zone under 60 characters.' },
    message: { required: 'Tell us what you would like to discuss.', min: 10, max: 3000, message: 'Write 10 to 3000 characters.' },
  };
}

/** The builder's contact step; the message is composed from the earlier steps. */
export const BUILDER_CONTACT_RULES: Rules = { name: NAME, email: EMAIL_RULE, company: COMPANY };

/** "42 / 1500" for a character counter. */
export function counterText(length: number, max: number): string {
  return `${length} / ${max}`;
}
