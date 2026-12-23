export interface Family {
  id: string;
  display_name: string;
  category?: number;
  attendees?: unknown[];
  [key: string]: any;
}

const FAMILY = 0;

export const familiesOf = (record: any): Family[] =>
  (record.folkattendee_set || []).flatMap((fa: any) => (fa.folk.category === FAMILY ? fa.folk : []));

/** The "+Add Person" menu item and the form's "New family member" button lead to the same page. */
export const newMemberPath = (family: Pick<Family, 'id' | 'display_name'>) =>
  `new?familyId=${family.id}&familyName=for%20${family.display_name}`;

export const newMemberLink = (family: Family) => {
  const suffix = family.category === FAMILY ? 'family' : '';
  return {
    familyId: family.id,
    href: newMemberPath(family),
    title: `Add a new member to ${family.display_name} ${suffix}`,
    text: `+New member to ${family.display_name}  ${suffix}`,
  };
};
