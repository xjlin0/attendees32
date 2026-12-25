/**
 * The query string the printed documents are asked for with: every answer in the form under its
 * own name, and one `divisions` parameter per chosen division.
 */
export function buildPrintQuery(formData: Record<string, any>): URLSearchParams {
  const params = new URLSearchParams(formData);
  params.delete('divisions');
  (formData.divisions as string[]).forEach((division) => params.append('divisions', division));
  return params;
}

/** Every slug a tag box offers, whether its options are flat or grouped. */
export function allTagSlugs(items: any[] = []): string[] {
  return items.flatMap((item) => ('items' in item ? item.items.map((child: any) => child.slug) : item.slug));
}

export const defaultReportDate = (today = new Date()): string =>
  today.toLocaleDateString('en', { day: '2-digit', month: 'long', year: 'numeric' });
