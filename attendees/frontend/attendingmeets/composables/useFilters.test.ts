import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { useFilters, OPTIONS_KEY } from './useFilters';
import type { Dataset } from '../types';

const MEETS = [{ key: 'Youth', items: [{ id: 100, slug: 'youth', display_name: 'Youth Group', assembly: 20 }] }];
const CHARACTERS = [{ key: 'Youth', items: [{ id: 7, slug: 'student', display_name: 'Student' }] }];
const dataset = { meetsEndpointBySlug: '/meets/', charactersEndpoint: '/characters/' } as Dataset;

let urls: string[] = [];
beforeEach(() => {
  urls = [];
  window.sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(decodeURIComponent(url));
    const data = url.startsWith('/meets/') ? MEETS : CHARACTERS;
    return new Response(JSON.stringify({ data }), { headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

const start = () => {
  const hooks = { refreshGrid: vi.fn(), validate: vi.fn() };
  return { hooks, filters: useFilters(dataset, hooks) };
};

describe('useFilters', () => {
  it('restores the stored meets once the lists arrive, and empties the characters as the legacy page did', async () => {
    window.sessionStorage.setItem(OPTIONS_KEY, JSON.stringify({ selectedMeetSlugs: ['youth'], selectedCharacterSlugs: ['student'] }));
    const { hooks, filters } = start();
    await filters.meetsSource.load();
    await settle();

    expect(filters.meets.value).toEqual(['youth']);
    expect(urls.find((url) => url.startsWith('/characters/'))).toContain('assemblies[]=20');
    expect(urls[0]).toContain('model=attendingmeet&start=');
    // Restoring the meets empties the characters, stored ones included, before their list arrives.
    expect(filters.characters.value).toEqual([]);
    expect(hooks.refreshGrid).not.toHaveBeenCalled();
  });

  it('leaves the choice alone when a widget loads a list by itself', async () => {
    const { filters } = start();
    await filters.meetsSource.load();
    await settle();
    filters.setMeets(['youth']);
    await settle();
    filters.setCharacters(['student']);

    await filters.meetsSource.load();
    await filters.charactersSource.load();
    await settle();

    expect(filters.meets.value).toEqual(['youth']);
    expect(filters.characters.value).toEqual(['student']);
  });

  it('offers every character again once the meet box is cleared and reloads its list', async () => {
    const { filters } = start();
    await filters.meetsSource.load();
    await settle();
    filters.setMeets(['youth']);
    await settle();
    filters.setCharacters(['student']);

    filters.setMeets([]);
    urls = [];
    await filters.meetsSource.load(); // the widget's own load after "clear"
    await settle();

    expect(urls.filter((url) => url.startsWith('/characters/'))).toEqual(['/characters/?take=9999&grouping=assembly_name']);
    expect(filters.characters.value).toEqual(['student']); // the chosen characters stay
  });

  it('empties the characters when other meets are chosen', async () => {
    const { hooks, filters } = start();
    filters.setMeets(['youth']);
    filters.setCharacters(['student']);
    hooks.refreshGrid.mockClear();

    filters.setMeets(['youth', 'choir']);

    expect(filters.characters.value).toEqual([]);
    expect(hooks.refreshGrid).toHaveBeenCalledOnce();
    expect(JSON.parse(window.sessionStorage.getItem(OPTIONS_KEY)!)).toMatchObject({
      selectedMeetSlugs: ['youth', 'choir'], selectedCharacterSlugs: [],
    });
  });

  it('asks for every meet when the date filter is off', async () => {
    const { filters } = start();
    filters.setFilterMeetsByDate(false);
    await settle();

    expect(urls.filter((url) => url.startsWith('/meets/')).pop()).toBe('/meets/?take=999&grouping=assembly_name&model=attendingmeet');
  });
});
