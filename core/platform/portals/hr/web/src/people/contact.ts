/** The emergency contact: one line on the record ("Ravi Rao (brother), +91 98765 43210"), three boxes in the form. */

export type ContactValues = { contactName: string; contactRelation: string; contactPhone: string };

const LINE = /^([^()]+?)(?: \(([^()]*)\))?, (\+?[\d\s-]{6,20})$/;

/** The parts of a line; text written any other way goes into the name, so nothing is lost. */
export function contactParts(line: string): ContactValues {
  const [, name, relation, phone] = LINE.exec(line.trim()) ?? [];
  return name && phone ? { contactName: name, contactRelation: relation ?? '', contactPhone: phone } : { contactName: line.trim(), contactRelation: '', contactPhone: '' };
}

/** The line the parts make, '' without any. */
export function contactLine({ contactName = '', contactRelation = '', contactPhone = '' }: Partial<ContactValues>): string {
  const relation = contactRelation.trim();
  const who = [contactName.trim(), relation && `(${relation})`].filter(Boolean).join(' ');
  return [who, contactPhone.trim()].filter(Boolean).join(', ');
}

/** Has the name box a number in it already (an older line kept whole)? */
export const hasNumber = (name = ''): boolean => /\d{6}/.test(name.replace(/[\s-]/g, ''));
