import type { Page } from '@playwright/test';

import { expect, test, visit, waitForGridRows } from './fixtures';

/**
 * The three "by assembly" grids are empty until meets and characters are
 * chosen, so each test chooses them and checks what the grid then shows.
 */

const JUNIOR = 'cfcch_children_ministry/cfcch_junior_regular_activity';
const CONGREGATION = 'cfcch_data_management/cfcch_congregation_data';

const headers = (page: Page) => page.locator('.dx-header-row td[role="columnheader"]:visible');

async function chooseAllMeets(page: Page) {
  await page.locator('.filter-meets-group input.select-all').check();
}

test.describe('attendings by assembly', () => {
  test('choosing meets fills the grid and reveals a column per meet', async ({ page, signIn }) => {
    await signIn('golden_children_organizer');
    await visit(page, `/persons/${JUNIOR}/datagrid_assembly_all_attendings/?characters=d7c8Fd_cfcch_kid_student`);
    await expect(page.locator('#filter-characters .dx-tag')).toHaveText(['Junior Student']);
    await expect(headers(page).filter({ hasText: 'The Rock' })).toHaveCount(0);

    await chooseAllMeets(page);
    const rows = await waitForGridRows(page, 'div.attendings');
    await expect(headers(page).filter({ hasText: 'The Rock' })).toHaveCount(1);
    await expect(rows.first()).toContainText('Junior Student');

    await page.locator('.filter-meets-group input.select-all').uncheck();
    await expect(rows).toHaveCount(0);
    await expect(headers(page).filter({ hasText: 'The Rock' })).toHaveCount(0);
  });

  test('a data manager also sees each attendee’s division', async ({ page, signIn }) => {
    await signIn('golden_data_organizer');
    await visit(page, `/persons/${CONGREGATION}/datagrid_assembly_data_attendings/?characters=d7c8Fd_cfcch_congregation_data_roster`);

    await chooseAllMeets(page);
    const rows = await waitForGridRows(page, 'div.attendings');
    await expect(rows.filter({ hasText: 'Zhiming Chen' })).toContainText('中文部');
  });
});

test.describe('attendances by assembly', () => {
  test('choosing meets and dates lists attendances grouped by gathering', async ({ page, signIn }) => {
    await signIn('golden_children_organizer');
    await visit(page, `/occasions/${JUNIOR}/datagrid_assembly_all_attendances/`);
    await expect(page.locator('.filter-characters-group input.select-all')).toBeChecked();

    await chooseAllMeets(page);
    const rows = await waitForGridRows(page, 'div.attendances');
    await expect(page.locator('div.attendances .dx-group-row').first()).toContainText('Gathering:');
    await expect(rows.filter({ hasText: 'Joshua Chen' }).first()).toContainText('CFCCH CM The Rock 3rd Grade');

    // A window that ends before any gathering empties the grid.
    const start = page.locator('.filter-start-date input[role="combobox"]').first();
    const finish = page.locator('.filter-finish-date input[role="combobox"]').first();
    await start.fill('01/01/2020 09:00 AM');
    await start.press('Enter');
    await finish.fill('01/02/2020 09:00 AM');
    await finish.press('Enter');
    await expect(rows).toHaveCount(0);
  });
});
