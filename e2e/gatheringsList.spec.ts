import { test, expect, Page } from '@playwright/test';

async function loadAllGatherings(page: Page) {
  await page.goto('/occasions/gatherings/');
  await page.waitForSelector('form.filters-dxform .dx-texteditor-input', { timeout: 15000 });
  await page.waitForTimeout(600);

  // Uncheck "Filter meets by date/time" so historical ci_seed meets are listed
  const filterMeetsCheckbox = page.locator('#custom-control-filter-meets-checkbox');
  await expect(filterMeetsCheckbox).toBeVisible();
  const isChecked = await filterMeetsCheckbox.evaluate((el) => el.classList.contains('dx-checkbox-checked'));
  if (isChecked) {
    await filterMeetsCheckbox.click();
    await page.waitForTimeout(600);
  }

  // Clear From / Till filters so historical seed gatherings appear
  const fromClear = page.locator('div.filter-from .dx-clear-button-area');
  if (await fromClear.isVisible()) {
    await fromClear.click();
  }
  const tillClear = page.locator('div.filter-till .dx-clear-button-area');
  if (await tillClear.isVisible()) {
    await tillClear.click();
  }
  await page.waitForTimeout(400);

  // Select all available meets
  await page.evaluate(() => {
    // @ts-ignore
    window.Attendees.gatherings.selectAllMeets();
  });

  await expect(
    page.locator('#gatherings-datagrid-container .dx-data-row').first()
  ).toBeVisible({ timeout: 15000 });
}

test.describe('Gatherings List Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/accounts/login/');
    await page.fill('input[name="login"]', 'jack');
    const password = process.env.C_PASSWORD || 'your_password_for_superuser_in_seed';

    await page.locator('input[name="password"]').evaluate((el, val) => {
      (el as HTMLInputElement).value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, password);

    await page.click('button[type="submit"]');
    await expect(page.locator('a[href="/accounts/logout/"]')).toBeVisible({ timeout: 15000 });
  });

  test('Should disable Upsert Attendances and hide Save when Editing mode is off, and close on Cancel', async ({ page }) => {
    await loadAllGatherings(page);

    await page.locator('#gatherings-datagrid-container .dx-data-row td u.text-info').first().click();

    const popup = page.locator('.dx-popup-normal');
    await expect(popup).toBeVisible({ timeout: 10000 });

    const bottomBar = popup.locator('.dx-popup-bottom');
    const upsertBtn = bottomBar.locator('.dx-button', { hasText: 'Upsert Attendances' });
    const saveBtn = bottomBar.locator('.dx-button', { hasText: 'Save' });
    const cancelBtn = bottomBar.locator('.dx-button', { hasText: 'Cancel' });

    await expect(upsertBtn).toBeVisible();
    await expect(upsertBtn).toHaveClass(/dx-state-disabled/);
    await expect(saveBtn).toBeHidden();
    await expect(cancelBtn).toBeVisible();

    await cancelBtn.click();
    await expect(popup).toBeHidden({ timeout: 10000 });
  });

  test('Should show primary Upsert Attendances button left of Save when Editing mode is on and call generate_attendances API', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loadAllGatherings(page);

    // Enable Editing mode and wait for dxSwitch value & grid editing state to activate
    const editSwitch = page.locator('div#custom-control-edit-switch');
    await expect(editSwitch).toBeVisible();
    await editSwitch.click();
    await expect(editSwitch).toHaveClass(/dx-switch-on-value/);
    await expect(page.locator('#gatherings-datagrid-container .dx-datagrid-addrow-button')).toBeVisible();

    // Open first gathering detail modal
    await page.locator('#gatherings-datagrid-container .dx-data-row td u.text-info').first().click();

    const popup = page.locator('.dx-popup-normal');
    await expect(popup).toBeVisible({ timeout: 10000 });

    const bottomBar = popup.locator('.dx-popup-bottom');
    const upsertBtn = bottomBar.locator('.dx-button', { hasText: 'Upsert Attendances' });
    const saveBtn = bottomBar.locator('.dx-button', { hasText: 'Save' });
    const cancelBtn = bottomBar.locator('.dx-button', { hasText: 'Cancel' });

    await expect(upsertBtn).toBeVisible();
    await expect(upsertBtn).not.toHaveClass(/dx-state-disabled/);
    await expect(upsertBtn).toHaveClass(/dx-button-default/);
    await expect(upsertBtn).toHaveClass(/dx-button-mode-contained/);
    await expect(saveBtn).toBeVisible();
    await expect(cancelBtn).toBeVisible();

    // Verify Upsert Attendances is placed to the left of Save
    const upsertBox = await upsertBtn.boundingBox();
    const saveBox = await saveBtn.boundingBox();
    expect(upsertBox).not.toBeNull();
    expect(saveBox).not.toBeNull();
    expect(upsertBox!.x).toBeLessThan(saveBox!.x);

    // Click Upsert Attendances and accept confirmation dialog
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toContain('upsert all attendances');
      await dialog.accept();
    });

    const [apiResponse] = await Promise.all([
      page.waitForResponse(
        (resp) => resp.url().includes('/generate_attendances/') && resp.request().method() === 'POST'
      ),
      upsertBtn.click(),
    ]);

    expect(apiResponse.status()).toBe(200);
    const body = await apiResponse.json();
    expect(body.success).toBe(true);
    expect(typeof body.gathering_id).toBe('number');
    expect(body.number_created).toBeGreaterThanOrEqual(0);
    expect(body.existing_count).toBeGreaterThanOrEqual(0);

    await expect(page.locator('.dx-toast-message')).toContainText('Processed attendances:', { timeout: 5000 });

    // Close via Cancel
    await cancelBtn.click();
    await expect(popup).toBeHidden({ timeout: 10000 });

    // Open Add New Gathering modal: Upsert Attendances should be hidden
    await page.locator('#gatherings-datagrid-container .dx-datagrid-addrow-button').click();
    await expect(popup).toBeVisible({ timeout: 10000 });
    await expect(upsertBtn).toBeHidden();
    await expect(saveBtn).toBeVisible();
    await expect(cancelBtn).toBeVisible();

    await cancelBtn.click();
    await expect(popup).toBeHidden({ timeout: 10000 });
    expect(pageErrors).toEqual([]);
  });

  test('Should discard edits on Cancel and persist edits on Save in the gathering modal', async ({ page }) => {
    await loadAllGatherings(page);

    // Enable Editing mode and wait for dxSwitch value & grid editing state to activate
    const editSwitch = page.locator('div#custom-control-edit-switch');
    await editSwitch.click();
    await expect(editSwitch).toHaveClass(/dx-switch-on-value/);
    await expect(page.locator('#gatherings-datagrid-container .dx-datagrid-addrow-button')).toBeVisible();

    const firstGatheringLink = page.locator('#gatherings-datagrid-container .dx-data-row td u.text-info').first();
    const popup = page.locator('.dx-popup-normal');
    const bottomBar = popup.locator('.dx-popup-bottom');
    const saveBtn = bottomBar.locator('.dx-button', { hasText: 'Save' });
    const cancelBtn = bottomBar.locator('.dx-button', { hasText: 'Cancel' });
    const noteTextarea = popup.locator('textarea.dx-texteditor-input');

    // Open modal and capture original note
    await firstGatheringLink.click();
    await expect(popup).toBeVisible({ timeout: 10000 });
    await expect(noteTextarea).toBeVisible();
    const originalNote = await noteTextarea.inputValue();

    // 1. Test Cancel discards changes without PATCH
    let patchSentOnCancel = false;
    const onRequest = (req: import('@playwright/test').Request) => {
      if (req.url().includes('/occasions/api/organization_team_gatherings/') && req.method() === 'PATCH') {
        patchSentOnCancel = true;
      }
    };
    page.on('request', onRequest);

    await noteTextarea.fill('Temp cancelled note');
    await noteTextarea.blur();
    await cancelBtn.click();
    await expect(popup).toBeHidden({ timeout: 10000 });
    page.off('request', onRequest);
    expect(patchSentOnCancel).toBe(false);

    // Reopen and verify original note is unchanged
    await firstGatheringLink.click();
    await expect(popup).toBeVisible({ timeout: 10000 });
    await expect(noteTextarea).toHaveValue(originalNote);

    // 2. Test Save sends PATCH and persists changes
    const updatedNote = originalNote ? `${originalNote} [e2e]` : 'E2E Saved Note';
    try {
      await noteTextarea.fill(updatedNote);
      await noteTextarea.blur();

      const [patchResponse] = await Promise.all([
        page.waitForResponse(
          (resp) =>
            resp.url().includes('/occasions/api/organization_team_gatherings/') &&
            resp.request().method() === 'PATCH'
        ),
        saveBtn.click(),
      ]);
      expect(patchResponse.status()).toBe(200);
      await expect(popup).toBeHidden({ timeout: 10000 });

      // Reopen and confirm persisted value
      await firstGatheringLink.click();
      await expect(popup).toBeVisible({ timeout: 10000 });
      await expect(noteTextarea).toHaveValue(updatedNote);
    } finally {
      // Restore original note so seed data stays clean
      if (!(await popup.isVisible())) {
        await firstGatheringLink.click();
        await expect(popup).toBeVisible({ timeout: 10000 });
      }
      await noteTextarea.fill(originalNote);
      await noteTextarea.blur();
      await Promise.all([
        page.waitForResponse(
          (resp) =>
            resp.url().includes('/occasions/api/organization_team_gatherings/') &&
            resp.request().method() === 'PATCH'
        ),
        saveBtn.click(),
      ]);
      await expect(popup).toBeHidden({ timeout: 10000 });
    }
  });
});
