import { describe, it, expect } from 'vitest';
import { endpointsFromDataset } from './useEndpoints';

describe('endpointsFromDataset', () => {
  it('reads the data-* attributes of #app', () => {
    const element = document.createElement('div');
    element.dataset.rostersEndpoint = '/rosters/';
    element.dataset.meetsEndpointBySlug = '/meets/';
    element.dataset.userCanWrite = 'false';
    const endpoints = endpointsFromDataset(element.dataset);
    expect(endpoints).toMatchObject({ rosters: '/rosters/', meets: '/meets/', meetsBySlug: '/meets/', userCanWrite: false });
    expect(endpoints.relations).toBe('/persons/api/all_relations/');
  });

  it('allows writing unless told otherwise', () => {
    expect(endpointsFromDataset({}).userCanWrite).toBe(true);
  });
});
