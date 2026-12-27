import { liveOrigin as origin } from './helpers/liveOrigin';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('live public surfaces have no WCAG A/AA violations', async ({ page }, testInfo) => {
  for (const path of ['', 'tracks/new', 'auth/callback?error=access_denied']) {
    await page.goto(origin + path);
    if (path === '') {
      const create = page.getByTestId('map-create-route');
      await expect(create).toBeVisible();
      await expect(create).toHaveAccessibleName('Create route');
      await expect(page.locator('.leaflet-control-attribution')).toBeVisible();
    }
    if (path === 'tracks/new') {
      await expect(page.getByRole('combobox',{name:'Routing activity'})).toBeVisible({timeout:20000});
      await page.getByTestId('edit-track-details').click();
      await page.getByTestId('track-name-input').fill('Длинное название маршрута в Дмитрове — проверка доступности');
    }
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' && !a.pending));
    const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
    await testInfo.attach(`axe-${path.split('/')[0] || 'home'}`,{body:JSON.stringify(result),contentType:'application/json'});
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
  }
});
