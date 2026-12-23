import { Endpoints } from '../types';

/**
 * The REST endpoints and permission flag that the Django template renders as
 * data-* attributes on #app (handed to the root component as `dataset`).
 * @param dataset The #app element's dataset.
 */
export function endpointsFromDataset(dataset: Record<string, string | undefined>): Endpoints {
  return {
    attendances: dataset.attendancesEndpoint || '',
    assemblies: dataset.assembliesEndpoint || '',
    categories: dataset.categoriesEndpoint || '',
    scheduledCategory: dataset.scheduledCategory || '1',
    meets: dataset.meetsEndpointBySlug || '',
    meetsBySlug: dataset.meetsEndpointBySlug || '',
    rosters: dataset.rostersEndpoint || '',
    attendingmeets: dataset.attendingmeetsEndpoint || '',
    attendings: dataset.attendingsEndpoint || '',
    characters: dataset.charactersEndpoint || '',
    teams: dataset.teamsEndpoint || '',
    divisions: dataset.divisionsEndpoint || '/whereabouts/api/user_divisions/',
    gatherings: dataset.gatheringsEndpoint || '/occasions/api/organization_team_gatherings/',
    searchAttendees: dataset.searchAttendeesEndpoint || '/persons/api/search_attendees_for_roster/',
    fastOnboard: dataset.fastOnboardEndpoint || '/persons/api/fast_onboard_attendee/',
    relations: dataset.relationsEndpoint || '/persons/api/all_relations/',
    userCanWrite: dataset.userCanWrite !== 'false',
  };
}
