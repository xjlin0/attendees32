/** The data-* attributes of #app, as Django renders them. */
export interface Dataset {
  assembliesEndpoint: string;
  attendingmeetsEndpoint: string;
  attendingsEndpoint: string;
  categoriesEndpoint: string;
  charactersEndpoint: string;
  meetsEndpointBySlug: string;
  teamsEndpoint: string;
  canMerge?: string;
  userCanWrite?: string;
}

/** What the page needs to know about a meet once the meet filter has loaded. */
export interface MeetRule {
  id: number;
  name: string;
  assembly: number;
  character?: number | null;
  meetStart: string;
  meetFinish: string;
  rules: { rule?: string | null; start: string; end: string; location?: string }[];
  defaultTillInWeeks?: number;
}

export type MeetRules = Record<string, MeetRule>;

/** One group of a tag box: the server groups meets and characters by assembly. */
export interface TagGroup {
  key?: string;
  slug?: string;
  items?: any[];
}
