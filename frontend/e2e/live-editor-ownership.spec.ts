import { liveOrigin as origin } from './helpers/liveOrigin';
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('live owner clears last category with delayed repeated Save and retains it after reload', async ({
    page,
}) => {
    const session = randomUUID();
    const id = randomUUID();
    const name = `Category regression ${id}`;
    const lon = 37.51 + parseInt(id.slice(0, 4), 16) / 10000000;
    await page.addInitScript((value) => localStorage.setItem('trackly_session_id', value), session);
    let releaseSave: () => void = () => {};
    const delayed = new Promise<void>((resolve) => {
        releaseSave = resolve;
    });
    let categoryWrites = 0;
    let createWrites = 0;
    page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/api/tracks/create')) createWrites++;
    });
    try {
        const created = await page.request.post(`${origin}api/tracks/create`, {
            data: {
                request_id: id,
                session_id: session,
                name,
                categories: ['walking'],
                geometry: {
                    type: 'MultiLineString',
                    coordinates: [
                        [
                            [lon, 56.34],
                            [lon + 0.002, 56.342],
                        ],
                    ],
                },
                waypoints: [
                    { lat: 56.34, lon, index: 0 },
                    { lat: 56.342, lon: lon + 0.002, index: 1 },
                ],
            },
        });
        expect(created.status()).toBe(201);
        await page.goto(`${origin}tracks/${id}/edit`);
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        await page.getByTestId('edit-track-details').click();
        await expect(page.getByRole('checkbox', { name: 'Walking', exact: true })).toBeChecked();
        await page.getByRole('checkbox', { name: 'Walking', exact: true }).uncheck();
        await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
        await page.route(`**/api/tracks/${id}/categories`, async (route) => {
            if (route.request().method() !== 'PATCH') return route.continue();
            categoryWrites++;
            expect(route.request().postDataJSON().categories).toEqual([]);
            const response = await route.fetch();
            await delayed;
            await route.fulfill({ response });
        });
        await page.getByTestId('top-bar-save').click();
        await expect.poll(() => categoryWrites).toBe(1);
        await expect(page.getByTestId('top-bar-save')).toBeDisabled();
        await page.keyboard.press('ControlOrMeta+s');
        await page.waitForTimeout(600);
        expect(categoryWrites).toBe(1);
        releaseSave();
        await expect(page).toHaveURL(`${origin}track/${id}`, { timeout: 15000 });
        expect(createWrites).toBe(0);
        const readback = await page.request.get(`${origin}api/tracks/${id}/simplified`, {
            headers: { 'x-session-id': session },
        });
        expect(readback.ok()).toBe(true);
        const saved = await readback.json();
        expect(saved.categories).toEqual([]);
        expect(saved.waypoints).toHaveLength(2);
        await page.reload();
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(page.getByText('No categories selected.', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Edit track geometry', exact: true }).click();
        await expect(page.getByTestId('top-bar-saved-badge')).toBeVisible();
        await page.getByTestId('edit-track-details').click();
        await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
    } finally {
        releaseSave();
        const response = await page.request.delete(`${origin}api/tracks/${id}`, { data: { session_id: session } });
        expect([200, 404]).toContain(response.status());
    }
});

test('live newly saved public link opens in clean guest session without owner permissions', async ({
    page,
    browser,
}) => {
    const session = randomUUID();
    const name = `Public regression ${randomUUID()}`;
    const offset = parseInt(randomUUID().slice(0, 4), 16) / 10000000;
    let id: string | undefined;
    const guest = await browser.newContext();
    await page.addInitScript((value) => localStorage.setItem('trackly_session_id', value), session);
    try {
        await page.goto(`${origin}tracks/new`);
        await page.getByRole('combobox', { name: 'Drawing tool', exact: true }).selectOption('straight');
        await page.getByTestId('route-points').click();
        await page.getByText('Edit points by coordinates', { exact: true }).click();
        for (const [lat, lon] of [
            [56.34 + offset, 37.51],
            [56.342 + offset, 37.513],
        ]) {
            await page.getByRole('spinbutton', { name: 'Latitude', exact: true }).fill(String(lat));
            await page.getByRole('spinbutton', { name: 'Longitude', exact: true }).fill(String(lon));
            await page.getByRole('button', { name: 'Add point', exact: true }).click();
        }
        await page.getByTestId('edit-track-details').click();
        await page.getByTestId('track-name-input').fill(name);
        const creation = page.waitForResponse(
            (response) => response.url().endsWith('/api/tracks/create') && response.request().method() === 'POST',
        );
        await page.getByTestId('top-bar-save').click();
        const response = await creation;
        expect(response.status()).toBe(201);
        id = (await response.json()).id;
        await expect(page).toHaveURL(`${origin}track/${id}`, { timeout: 15000 });
        await page.reload();
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit track name', exact: true })).toBeVisible();
        const visitor = await guest.newPage();
        await visitor.goto(page.url());
        await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
        expect(await visitor.evaluate(() => localStorage.getItem('trackly_session_id'))).not.toBe(session);
        for (const action of [
            'Edit track name',
            'Edit track geometry',
            'Delete track',
            'Edit categories',
            'Add description',
        ]) {
            await expect(visitor.getByRole('button', { name: action, exact: true })).toHaveCount(0);
        }
        const publicRead = await visitor.request.get(`${origin}api/tracks/${id}/simplified`);
        expect(publicRead.ok()).toBe(true);
        expect((await publicRead.json()).is_owner).toBe(false);
        await visitor.reload();
        await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
        await visitor.goto(`${origin}tracks/${id}/edit`);
        await expect(visitor).toHaveURL(`${origin}track/${id}`, { timeout: 15000 });
        await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(visitor.getByTestId('top-bar-save')).toHaveCount(0);
        const denied = await visitor.request.patch(`${origin}api/tracks/${id}/categories`, {
            data: { session_id: randomUUID(), categories: ['running'] },
        });
        expect(denied.status()).toBe(403);
        const ownerRead = await page.request.get(`${origin}api/tracks/${id}/simplified`, {
            headers: { 'x-session-id': session },
        });
        expect((await ownerRead.json()).categories).toEqual([]);
    } finally {
        await guest.close();
        if (id) {
            const response = await page.request.delete(`${origin}api/tracks/${id}`, {
                data: { session_id: session },
            });
            expect([200, 404]).toContain(response.status());
        }
    }
});
