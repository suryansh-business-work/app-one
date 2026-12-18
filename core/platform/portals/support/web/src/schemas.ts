/**
 * The forms' rules: the same limits and messages the Support server checks, so a request it would refuse is caught
 * here first.
 */
import { z } from '@dashapp/platform-ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tooLong = (max: number) => `Use at most ${max} characters`;
const optionalEmail = (message: string) => z.string().trim().refine((v) => !v || EMAIL.test(v), message);

export const ticketSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(200, tooLong(200)),
  customer: z.string().trim().max(200, tooLong(200)),
  email: optionalEmail('Enter a valid email'),
  phone: z.string().trim().max(40, tooLong(40)),
  channel: z.string(),
  category: z.string().min(1, 'Choose one of the options.'),
  priority: z.enum(['low', 'medium', 'high', 'urgent'], { error: 'Choose one of the options.' }),
  description: z.string().trim().min(1, 'Message is required').max(10000, tooLong(10000)),
  assignee: optionalEmail('Enter a valid email'),
});

/** A message: text, files or both. */
export const replySchema = (files: number) =>
  z.object({ body: z.string().trim().min(files ? 0 : 1, 'Reply text is required').max(10000, 'Use at most 10000 characters') });

export const reasonSchema = z.object({ reason: z.string().trim().max(500, tooLong(500)) });

export const feedbackSchema = z.object({
  rating: z.number({ error: 'Rating must be 1-5' }).int('Rating must be 1-5').min(1, 'Rating must be 1-5').max(5, 'Rating must be 1-5'),
  comment: z.string().trim().max(1000, tooLong(1000)),
});

/** Who a chat's visitor is. */
export const visitorSchema = z.object({
  visitor: z.string().trim().min(1, "Enter the visitor's name").max(120, tooLong(120)),
  email: optionalEmail('Enter a valid email'),
  phone: z.string().trim().max(40, tooLong(40)),
});

/** A chat a visitor starts: only the message is needed. */
export const startChatSchema = z.object({
  visitor: z.string().trim().max(120, tooLong(120)),
  email: optionalEmail('Enter a valid email'),
  message: z.string().trim().min(1, 'Write a message').max(2000, tooLong(2000)),
});

/** The address a customer's list of tickets goes to. */
export const myTicketsSchema = z.object({ email: z.string().trim().min(1, 'Enter your email').regex(EMAIL, 'Enter a valid email') });

/** A new ticket from a customer's own page. */
export const customerTicketSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(200, tooLong(200)),
  message: z.string().trim().min(1, 'Message is required').max(10000, tooLong(10000)),
});

const digits = (v: string) => v.replace(/\D/g, '').length;
/** An urgent alert: a way to reach the person, and little else. */
export const urgentSchema = z
  .object({
    name: z.string().trim().max(120, tooLong(120)),
    phone: z.string().trim().refine((v) => !v || digits(v) >= 6, 'Enter a valid phone number'),
    email: optionalEmail('Enter a valid email'),
    message: z.string().trim().max(1000, tooLong(1000)),
    place: z.string().trim().max(300, tooLong(300)),
  })
  .refine((v) => v.phone || v.email, { message: 'Enter a phone number, so we can reach you', path: ['phone'] });

export const resolutionSchema = z.object({ resolution: z.string().trim().min(1, 'Write how it ended').max(2000, tooLong(2000)) });

/** A question from the public help page. */
export const questionSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').min(5, 'Use at least 5 characters').max(500, tooLong(500)),
  email: optionalEmail('Enter a valid email'),
});

export const callbackSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name").max(200, tooLong(200)),
  phone: z.string().trim().min(1, 'No phone number to call').max(40, tooLong(40)),
  email: optionalEmail('Enter a valid email'),
  reason: z.string().trim().max(500, tooLong(500)),
  preferredTime: z.string(),
});

/** The call outcome: minutes may be blank; a number must be more than 0. */
export const outcomeSchema = z.object({
  durationMinutes: z.string().trim().refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) > 0), 'Enter the minutes, more than 0'),
  conclusion: z.string().trim().max(1000, 'Use at most 1000 characters'),
});

export const faqSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(500, 'Use at most 500 characters'),
  answer: z.string().trim().min(1, 'Answer is required').max(10000, 'Use at most 10000 characters'),
  category: z.string().min(1, 'Choose one of the options.'),
  active: z.boolean(),
});

/** The Report a Problem form, with the minimum length the Settings page sets. */
export const problemSchema = (minLength: number) =>
  z.object({
    reporter: z.string().trim().min(1, 'Say who reported it').max(200, tooLong(200)),
    email: optionalEmail('Enter a valid email'),
    category: z.string().min(1, 'Pick a category'),
    message: z.string().trim().min(minLength, `Please write at least ${minLength} characters`).max(5000, tooLong(5000)),
  });

export const VIDEO_FORMATS = ['mp4', 'mov', 'webm', 'm4v'] as const;
export const MAX_LEARNING_SECONDS = 900;

/** A learning's fixed checks; the Settings rules (length window, formats, required parts) are the server's to apply. */
export const learningSchema = z.object({
  title: z.string().trim().min(1, 'Give the learning a title').max(120, 'Use at most 120 characters'),
  description: z.string().trim().max(2000, 'Use at most 2000 characters'),
  topic: z.string().min(1, 'Pick a topic'),
  language: z.string(),
  videoUrl: z
    .string()
    .trim()
    .min(1, 'Add the video link')
    .refine((v) => /^https:\/\/[^\s]+$/i.test(v), 'The video must be an https link'),
  durationSec: z
    .string()
    .trim()
    .refine((v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= MAX_LEARNING_SECONDS), `Use a whole number of seconds from 0 to ${MAX_LEARNING_SECONDS}`),
  status: z.enum(['draft', 'published']),
  sortOrder: z
    .string()
    .trim()
    .refine((v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 9999), 'Use a whole number from 0 to 9999'),
});

export const TICKET_TOKEN = '{{ticket_no}}';
const hours = z
  .string()
  .trim()
  .refine((v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 720 && v !== '', 'Use a whole number of hours from 1 to 720');

export const replyTemplateSchema = z.object({
  replyTemplate: z
    .string()
    .trim()
    .min(1, 'Write the reply')
    .max(5000, 'Use at most 5000 characters')
    .refine((v) => v.includes(TICKET_TOKEN), 'The reply message must include {{ticket_no}} — it is the reference the sender quotes back.'),
});

export const slaSchema = z
  .object({ slaMinHours: hours, slaMaxHours: hours })
  .refine((v) => Number(v.slaMaxHours) >= Number(v.slaMinHours), { message: 'The longest time cannot be shorter than the shortest', path: ['slaMaxHours'] });

const slaHours = z
  .string()
  .trim()
  .refine((v) => v !== '' && Number(v) > 0 && Number(v) <= 720, 'Use more than 0 and at most 720 hours');
const whole = (lo: number, hi: number) =>
  z
    .string()
    .trim()
    .refine((v) => v !== '' && Number.isInteger(Number(v)) && Number(v) >= lo && Number(v) <= hi, `Use a whole number from ${lo} to ${hi}`);

export const settingsSchema = z
  .object({
    slaUrgentHours: slaHours,
    slaHighHours: slaHours,
    slaMediumHours: slaHours,
    slaLowHours: slaHours,
    reopenDays: whole(0, 30),
    utcOffsetMinutes: whole(-720, 840),
    chatWelcome: z.string().trim().max(300, tooLong(300)),
    problemQuestion: z.string().trim().max(500, tooLong(500)),
    problemHint: z.string().trim().max(500, tooLong(500)),
    problemMinLength: whole(1, 5000),
    problemMaxScreenshots: whole(1, 10),
    learningMaxVideoMb: whole(1, 300),
    learningMinSeconds: whole(0, MAX_LEARNING_SECONDS),
    learningMaxSeconds: whole(1, MAX_LEARNING_SECONDS),
    learningFormats: z.array(z.string()).min(1, 'Allow at least one video format'),
  })
  .refine((v) => Number(v.learningMinSeconds) <= Number(v.learningMaxSeconds), { message: 'The shortest length cannot be more than the longest', path: ['learningMinSeconds'] });
