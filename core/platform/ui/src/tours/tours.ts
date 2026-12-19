import { t } from '../i18n/texts.ts';
import type { PortalDefinition, Section, Tour } from '../types.ts';

/** The tour every portal has; its id on the server (`PUT /api/tours/start`). */
export const START = 'start';
const PLAY = 'dashapp:tour';

/** Plays a tour again (the account menu), from its first step. */
export const playTour = (id: string) => void window.dispatchEvent(new CustomEvent<string>(PLAY, { detail: id }));

export function onPlayTour(hear: (id: string) => void) {
  const on = (event: Event) => hear((event as CustomEvent<string>).detail);
  window.addEventListener(PLAY, on);
  return () => window.removeEventListener(PLAY, on);
}

/** The tours for somebody who may open `sections`: the short one of every portal, then the portal's own without the steps of pages they do not have. */
export function toursOf(definition: PortalDefinition, sections: readonly Section[]): Tour[] {
  const open = new Set(sections.map((section) => section.id));
  const own = (definition.tours ?? []).map((tour) => ({ ...tour, steps: tour.steps.filter((step) => !step.section || open.has(step.section)) }));
  return [
    {
      id: START,
      title: t('Getting around'),
      steps: [
        { target: 'menu', title: t('The menu'), text: t('Every page of {{portal}} is here. Search it, close a group, or shrink it to icons.', { portal: definition.name }) },
        { target: 'organization', title: t('Your organization'), text: t('You work in one organization at a time. Switch to another one of yours here.') },
        { target: 'apps', title: t('The other apps'), text: t('Open the other DashApp apps of your organization from here. You stay signed in.') },
        { target: 'account', title: t('Your account'), text: t('Your language, signing out, and every tour to take again.') },
      ],
    },
    ...own.filter((tour) => tour.steps.length > 0),
  ];
}
