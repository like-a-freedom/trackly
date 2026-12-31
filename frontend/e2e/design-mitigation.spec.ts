import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
declare global {
 interface Window {
  __clusterMotion: {frames: string[]; blankFrames: number};
  __clusterMotionDone: boolean;
 }
}

const build = path.resolve(process.env.TRACKLY_BUILD_DIR ?? 'dist');
const evidence = path.resolve(process.env.TRACKLY_EVIDENCE_DIR ?? 'test-results/design-evidence');
const types: Record<string,string> = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.wasm':'application/wasm', '.png':'image/png', '.svg':'image/svg+xml', '.json':'application/json' };

test.beforeEach(async ({ page }, testInfo) => {
 const editorFixture = testInfo.title.startsWith('editor ');
 await page.route('http://localhost:81/**', async route => {
  const request = route.request(); const url = new URL(request.url());
  if (url.pathname === '/api/feature-flags') return route.fulfill({ json:{auth:false,editor:true} });
  if (editorFixture && url.pathname === '/api/elevation/preview') {
   const coordinates = request.postDataJSON()?.coordinates ?? [];
   return route.fulfill({json:{elevation_profile:coordinates.map((_:unknown,index:number)=>100+index*15),elevation_gain:Math.max(0,coordinates.length-1)*15,elevation_loss:0,elevation_min:100,elevation_max:100+Math.max(0,coordinates.length-1)*15}});
  }
  if (editorFixture && url.pathname.startsWith('/graphs/')) return route.fulfill({status:503,json:{error:'Road graph is outside this coordinate-entry fixture'}});
  if (url.pathname === '/api/elevation/preview') return route.fulfill({status:503,json:{error:'Elevation unavailable in the browser fixture'}});
  if (url.pathname.startsWith('/api/')) {
   // Editor regressions run without either application server or a live API.
   if (editorFixture) return route.fulfill({json:{type:'FeatureCollection',features:[]}});
   try {
    const response = await route.fetch({url:`${process.env.TRACKLY_TEST_API ?? 'http://localhost:8080'}${url.pathname}${url.search}`});
    return route.fulfill({response});
   } catch {
    return route.fulfill({status:503,json:{error:'Local API unavailable'}});
   }
  }
  const file = path.resolve(build, url.pathname === '/' ? 'index.html' : '.'+url.pathname);
  if (!file.startsWith(build+path.sep)) return route.fulfill({status:403});
  try { return route.fulfill({body:await readFile(file),contentType:types[path.extname(file)] ?? 'application/octet-stream'}); }
  catch { return route.fulfill({body:await readFile(path.join(build,'index.html')),contentType:'text/html'}); }
 });
 if (editorFixture) {
  await page.route(/^https?:\/\/(?!localhost:81(?:\/|$))/, route => {
   const url = new URL(route.request().url());
   if (url.port === '8080') throw new Error('Editor fixture must not call port 8080');
   return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eef2ec"/></svg>'});
  });
 }
});

test.afterEach(async ({page}) => { await page.unrouteAll({behavior:'ignoreErrors'}); });

const editorViewports = [{width:1440,height:900},{width:1280,height:800},{width:768,height:1024},{width:390,height:844},{width:320,height:568},{width:844,height:390}];
const coordinatePoints = [[56.04,37.83],[56.05,37.84],[56.045,37.85]];

for (const activation of ['click', 'Enter']) {
 test(`editor loads on first ${activation} from a map button with a visible hint`, async ({page}) => {
  await page.goto('/');
  const create = page.getByTestId('map-create-route');
  if (activation === 'click') await create.hover();
  else await create.focus();
  await expect(page.getByRole('tooltip', {name:'Create route'})).toBeVisible();
  if (activation === 'click') await create.click({timeout:5000});
  else await create.press('Enter', {timeout:5000});
  await expect(page.getByTestId('top-bar-save')).toBeVisible();
  await expect(page.getByRole('tooltip', {name:'Create route'})).toBeHidden();
 });
}

async function expectReachable(locator: Locator) {
 await expect(locator).toBeVisible();
 await locator.scrollIntoViewIfNeeded();
 await expect(locator).toBeInViewport();
 expect(await locator.evaluate(element => {
  const box = element.getBoundingClientRect();
  const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return target !== null && (element === target || element.contains(target));
 })).toBe(true);
}

async function expectUnclipped(locator: Locator) {
 const clipping = await locator.evaluate(element => {
  const box = element.getBoundingClientRect();
  let top = 0; let left = 0; let right = innerWidth; let bottom = innerHeight;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
   const style = getComputedStyle(parent); const bounds = parent.getBoundingClientRect();
   if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {left=Math.max(left,bounds.left);right=Math.min(right,bounds.right);}
   if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {top=Math.max(top,bounds.top);bottom=Math.min(bottom,bounds.bottom);}
  }
  return {x:Math.max(0,left-box.left,box.right-right),y:Math.max(0,top-box.top,box.bottom-bottom)};
 });
 expect(clipping.x,'Element must fit its visible horizontal area').toBeLessThanOrEqual(1);
 expect(clipping.y,'Element must fit its visible vertical area').toBeLessThanOrEqual(1);
}

async function hoverMarkerPixels(page: Page, visibleOnly = false) {
 // Leaflet uses Canvas for vector markers, so there is no SVG path to query.
 return page.locator('.leaflet-marker-pane canvas').evaluateAll((canvases, checkVisibility) => canvases.reduce((count, element) => {
  const canvas = element as HTMLCanvasElement;
  const pixels = canvas.getContext('2d')?.getImageData(0,0,canvas.width,canvas.height).data;
  if (!pixels) return count;
  const box = canvas.getBoundingClientRect();
  for (let index=0;index<pixels.length;index+=4) {
   if (pixels[index]<70 && pixels[index+1]>100 && pixels[index+1]<175 && pixels[index+2]>190 && pixels[index+3]>128) {
    const x = box.left + (index/4 % canvas.width) * box.width/canvas.width;
    const y = box.top + Math.floor(index/4/canvas.width) * box.height/canvas.height;
    if (!checkVisibility || document.elementFromPoint(x,y)?.closest('.leaflet-container')) count++;
   }
  }
  return count;
 },0),visibleOnly);
}

async function addCoordinateRoute(page: Page) {
 await page.getByRole('combobox',{name:'Drawing tool',exact:true}).selectOption('straight');
 await page.getByTestId('route-points').click();
 const controls = page.getByTestId('editor-point-controls');
 await controls.getByText('Edit points by coordinates',{exact:true}).click();
 for (const [latitude,longitude] of coordinatePoints) {
  await controls.getByLabel('Latitude',{exact:true}).fill(String(latitude));
  await controls.getByLabel('Longitude',{exact:true}).fill(String(longitude));
  await controls.getByRole('button',{name:'Add point',exact:true}).click();
 }
 await expect(controls.getByTestId('anchor-row')).toHaveCount(3);
 await expect(page.getByTestId('top-bar-save')).toBeEnabled();
 return controls;
}

async function moveCamera(page: Page) {
 const map = page.locator('.editor-map-region .leaflet-container');
 const box = await map.boundingBox();
 expect(box).not.toBeNull();
 const start = {x:box!.x+box!.width*0.6,y:box!.y+box!.height*0.45};
 await page.mouse.move(start.x,start.y);
 await page.mouse.down();
 await page.mouse.move(start.x-65,start.y+35,{steps:10});
 await page.mouse.up();
}

test('editor names the drawing tools, then guides the first two points offline', async ({page},info) => {
 await page.setViewportSize({width:320,height:568});
 await page.goto('/tracks/new');
 await expect(page.getByTestId('auto-coverage')).toHaveText('Covered roads');
 await page.getByTestId('top-bar-switch-to-manual').click();
 const rail = page.getByTestId('editor-left-rail');
 for (const label of ['Place','Points','Details']) await expect(rail.getByText(label,{exact:true})).toBeVisible();
 const profile = page.getByTestId('editor-profile');
 await expect(profile).toContainText('Add two route points');
 await expect(profile.locator('dl')).toHaveCount(0);
 await page.getByTestId('edit-track-details').click();
 await page.getByTestId('track-name-input').fill('Лесной круг');
 await page.getByRole('checkbox',{name:'Walking',exact:true}).check();
 await page.getByRole('button',{name:'Close panel'}).click();
 await expect(page.getByTestId('editor-left-rail').locator('.activity')).toContainText('Walking');
 await page.context().setOffline(true);
 await page.mouse.click(100,250);
 await expect(profile).toContainText('Add one more');
 await page.screenshot({path:info.outputPath('one.png'),animations:'disabled'});
 await page.mouse.click(190,312);
 await expect(profile.getByText('Distance',{exact:true})).toBeVisible();
 await expect(page.getByTestId('top-bar-save')).toBeEnabled();
 await expect(page.getByTestId('top-bar-track-name')).toHaveText('Лесной круг');
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trackly_draft')??'{}').track?.segments[0].points.length)).toBe(2);
 await page.context().setOffline(false);
});

test('editor panels return to each invoking control across rotation and keyboard resize', async ({page},info) => {
 await page.setViewportSize({width:320,height:568});
 await page.goto('/tracks/new');
 const points = page.getByTestId('route-points');
 const details = page.getByRole('button',{name:'Details',exact:true}).first();
 const name = page.getByTestId('track-name-input');
 const title = page.getByTestId('edit-track-details');
 const menu = page.getByTestId('top-bar-overflow-toggle');
 const close = page.getByRole('button',{name:'Close panel',exact:true});
 for (const trigger of [points,details,title,menu]) {
  await trigger.click();
  if (trigger===menu) await page.getByRole('button',{name:'Route tools'}).click();
  await expect(page.getByTestId('track-editor-left-panel').locator(':focus')).toHaveCount(1);
  await close.click();
  await expect(trigger).toBeFocused();
 }
 await points.focus();
 await page.keyboard.press('i');
 await expect(name).toBeFocused();
 const longName = 'Перевал вдоль хребта '.repeat(5);
 await name.fill(longName);
 await page.evaluate(()=>document.documentElement.style.fontSize='20px');
 await page.setViewportSize({width:390,height:420});
 await expectReachable(name);
 await expectReachable(close);
 await expectReachable(page.getByTestId('top-bar-save'));
 await page.screenshot({path:info.outputPath('editor-keyboard.png')});
 await expectUnclipped(page.getByTestId('track-editor-left-panel').locator('nav').first());
 const rail = page.getByTestId('editor-left-rail');
 if (await rail.isVisible()) await expectUnclipped(rail);
 const retry = page.getByTestId('top-bar-reload-graph');
 if (await retry.isVisible()) await expectReachable(retry);
 await name.press('Escape');
 await expect(points).toBeFocused();
 await page.setViewportSize({width:844,height:390});
 await title.click();
 await expect(name).toHaveValue(longName);
 await expectReachable(name);
 await expectReachable(close);
 await close.press('Escape');
 await expect(title).toBeFocused();
});

test('editor retains the selected stop through panel switches, profile, rotation and return to drawing', async ({page})=>{
 await page.goto('/tracks/new');
 const controls = await addCoordinateRoute(page);
 await controls.locator('summary').click();
 await controls.getByTestId('anchor-select-1').click();
 await controls.getByTestId('point-move-down').click();
 const selected = controls.getByTestId('anchor-select-2');
 await expect(selected).toHaveAttribute('aria-current','true');
 await page.getByRole('button',{name:'Close panel'}).click();
 await page.getByTestId('editor-profile-toggle').click();
 await page.getByTestId('route-points').click();
 await expect(selected).toHaveAttribute('aria-current','true');
 await page.setViewportSize({width:390,height:844});
 await expect(selected).toHaveAttribute('aria-current','true');
 await page.getByRole('button',{name:'Close panel'}).click();
 await expect(page.getByTestId('editor-profile-toggle')).toHaveAttribute('aria-expanded','false');
 await page.getByTestId('editor-map-region').click({position:{x:140,y:245}});
 await page.getByTestId('route-points').click();
 await expect(controls.getByTestId('anchor-row')).toHaveCount(4);
});

for (const viewport of editorViewports) {
 test(`editor Points Details and Profile stay reachable at ${viewport.width}x${viewport.height}`, async ({page},testInfo) => {
  await page.setViewportSize(viewport);
  await page.goto('/tracks/new');
  await expectReachable(page.getByTestId('top-bar-save'));
  await expectReachable(page.getByTestId('route-points'));
  for (const [name,value] of [['Drawing tool','straight'],['Routing activity','cycling']]) {
   const input = page.getByLabel(name,{exact:true});
   await expect(input).toBeInViewport({ratio:1});
   await input.click({trial:true});
   await input.selectOption(value);
   await expect(input).toHaveValue(value);
  }
  const controls = await addCoordinateRoute(page);
  await controls.locator('summary').click();
  await controls.getByTestId('anchor-select-1').click();
  await expectReachable(controls.getByRole('button',{name:'Move selected point down',exact:true}));
  await controls.getByRole('button',{name:'Move selected point down',exact:true}).click();
  await expect(controls.getByTestId('anchor-select-2')).toHaveAttribute('aria-current','true');
  await expectReachable(controls.getByRole('button',{name:'Show selected point on map',exact:true}));
  await page.screenshot({path:testInfo.outputPath('editor-points.png'),fullPage:true,animations:'disabled'});
  await page.getByTestId('panel-tab-description').click();
  await expect(page.getByTestId('track-name-input')).toHaveCount(1);
  await expectReachable(page.getByTestId('track-name-input'));
  await page.getByTestId('track-name-input').fill(`Coordinate route ${viewport.width}`);
  await page.getByTestId('track-desc-input').fill('Details remain editable after reordering points.');
  await expectReachable(page.getByRole('button',{name:'Close panel',exact:true}));
  await page.screenshot({path:testInfo.outputPath('editor-details.png'),fullPage:true,animations:'disabled'});
  await page.getByRole('button',{name:'Close panel',exact:true}).click();
  await page.getByRole('button',{name:'Fit route',exact:true}).click();
  await expectReachable(page.getByTestId('editor-profile-toggle'));
  await page.getByTestId('editor-profile-toggle').click();
  const slider = page.getByRole('slider',{name:'Explore elevation along route',exact:true});
  await expectReachable(slider);
  await slider.press('End'); await slider.press('Enter');
  await expect(page.getByTestId('profile-unpin')).toBeVisible();
  expect((await page.getByTestId('profile-unpin').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId('editor-profile')).toContainText('Pinned');
  await expect.poll(() => hoverMarkerPixels(page,true)).toBeGreaterThan(0);
  await page.screenshot({path:testInfo.outputPath('editor-profile.png'),fullPage:true,animations:'disabled'});
  await expectUnclipped(slider.locator('..'));
  await expectUnclipped(page.getByTestId('editor-profile').locator('dl'));
  await slider.press('Escape');
  await expect(page.getByTestId('profile-unpin')).toHaveCount(0);
  await expect.poll(() => hoverMarkerPixels(page)).toBe(0);
  await page.getByTestId('editor-profile-toggle').click();
  await expect(slider).toHaveCount(0);
  await page.getByTestId('edit-track-details').click();
  await expect(page.getByTestId('track-name-input')).toHaveValue(`Coordinate route ${viewport.width}`);
  await expect(page.getByTestId('track-name-input')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const region = await page.getByTestId('editor-map-region').boundingBox();
  expect(region!.height).toBeGreaterThan(100);
 });
}

test('editor restores a draft while offline road actions are also visible',async ({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/tracks/new');
 await page.getByTestId('edit-track-details').click();
 await page.getByTestId('track-name-input').fill('Restore offline');
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('trackly_draft'))).toContain('Restore offline');
 await page.reload();
 await expect(page.getByTestId('top-bar-reload-graph')).toBeVisible();
 const restore = page.getByTestId('top-alert-restore-draft');
 await expectReachable(restore);
 await restore.click();
 await expect(page.getByTestId('top-bar-track-name')).toHaveText('Restore offline');
});

test('editor coordinate draft survives reload and camera changes before Restore',async ({page},testInfo) => {
 await page.setViewportSize({width:390,height:844});
 await page.goto('/tracks/new');
 await addCoordinateRoute(page);
 await page.getByTestId('panel-tab-description').click();
 await page.getByTestId('track-name-input').fill('Draft regression route');
 await page.getByTestId('track-desc-input').fill('Coordinates and description survive camera changes.');
 await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track?.name)).toBe('Draft regression route');
 const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track);
 expect(draft.segments[0].points).toEqual(coordinatePoints);
 await page.reload();
 await expect(page.getByTestId('top-alert-restore-draft')).toBeVisible();
 await moveCamera(page);
 await page.setViewportSize({width:844,height:390});
 // The old loss happened after the 500ms autosave debounce, while recovery awaited a decision.
 await page.waitForTimeout(1200);
 expect(await page.evaluate(() => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track)).toEqual(draft);
 await page.screenshot({path:testInfo.outputPath('editor-pending-restore.png'),fullPage:true,animations:'disabled'});
 await page.getByTestId('top-alert-restore-draft').click();
 await expect(page.getByTestId('top-bar-track-name')).toHaveText('Draft regression route');
 await expect(page.getByTestId('top-bar-save')).toBeEnabled();
 await page.getByTestId('route-points').click();
 await expect(page.getByTestId('editor-point-controls').getByTestId('anchor-row')).toHaveCount(3);
 await page.getByTestId('panel-tab-description').click();
 await expect(page.getByTestId('track-desc-input')).toHaveValue('Coordinates and description survive camera changes.');
 await page.getByRole('button',{name:'Close panel',exact:true}).click();
 await moveCamera(page);
 await page.waitForTimeout(700);
 expect(await page.evaluate(() => JSON.parse(localStorage.getItem('trackly_draft') ?? '{}').track)).toEqual(draft);
 await page.screenshot({path:testInfo.outputPath('editor-restored.png'),fullPage:true,animations:'disabled'});
});

const fixtureId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const fixtureTrack = {id:fixtureId,name:'Design verification route',description:'Synthetic browser fixture',categories:['walking'],length_km:2.5,duration_seconds:1800,elevation_up:120,elevation_gain:120,elevation_loss:100,geom_geojson:{type:'MultiLineString',coordinates:[[[37.83,56.04],[37.84,56.05],[37.85,56.06]]]},created_at:'2026-10-05T00:00:00Z',is_public:true};
for (const viewport of [{width:1280,height:800},{width:390,height:844},{width:320,height:568}]) {
 test(`home, import and track details remain usable at ${viewport.width}px`,async ({page}) => {
  await page.setViewportSize(viewport);
  let trackName = fixtureTrack.name;
  await page.route('**/api/tracks**', route => {
   const pathname = new URL(route.request().url()).pathname;
   if (pathname.endsWith('/pois') || pathname.endsWith('/distance-markers')) return route.fulfill({json:[]});
   if (pathname.includes(fixtureId)) return route.fulfill({json:{...fixtureTrack,name:trackName}});
   return route.fulfill({json:{type:'FeatureCollection',features:[]}});
  });
  await page.goto('/');
  await expect(page.locator('.map-controls-overlay').getByRole('button',{name:'Create route',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Upload file',exact:true}).click();
  await expect(page.getByLabel('Choose GPX or KML track')).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:path.join(evidence,`home-import-${viewport.width}.png`),fullPage:true,animations:'disabled'});
  await page.goto('/track/'+fixtureId);
  await expect(page.getByText('Design verification route',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Distance',{exact:true}).first()).toBeVisible();
  const panel = await page.locator('.track-detail-flyout').boundingBox();
  expect(panel!.x).toBe(0);
  expect(panel!.width).toBe(viewport.width);
  expect(panel!.y + panel!.height).toBeCloseTo(viewport.height, 0);
  expect(panel!.height).toBeLessThanOrEqual(viewport.height / 2 + 1);
  if (viewport.width > 900) {
   const title = await page.locator('.title-with-edit').boundingBox();
   const actions = await page.locator('.track-name-block .header-actions').boundingBox();
   expect(actions!.x).toBeGreaterThan(title!.x + title!.width);
   expect(Math.abs(actions!.y - title!.y)).toBeLessThan(10);
   await expect(page.locator('.basic-info-grid')).toHaveCSS('display', 'grid');
   const stats = await page.locator('.basic-info-grid .stat-item').evaluateAll(items => items.map(item => item.getBoundingClientRect().y));
   expect(stats).toHaveLength(2);
   expect(stats[0]).toBe(stats[1]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:path.join(evidence,`track-${viewport.width}.png`),fullPage:true,animations:'disabled'});
  if(viewport.width>900) {
   await expect(page.locator('.fullscreen-map')).toHaveCSS('width',`${viewport.width}px`);
   await page.getByRole('button',{name:'Collapse panel',exact:true}).click();
   await expect(page.locator('.fullscreen-map')).toHaveCSS('width',`${viewport.width}px`);
   await page.getByRole('button',{name:'Expand panel',exact:true}).click();
   await expect(page.locator('.fullscreen-map')).toHaveCSS('width',`${viewport.width}px`);
  }
  trackName = 'LongUnbrokenTrackName'.repeat(12);
  await page.reload();
  await expect(page.locator('.track-name-block h2')).toHaveText('LongUnbrokenTrackName'.repeat(12));
  const actions = await page.locator('.track-name-block .header-actions').boundingBox();
  expect(actions!.x).toBeGreaterThanOrEqual(0);
  expect(actions!.x + actions!.width).toBeLessThanOrEqual(viewport.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
}
test('account distinguishes an empty collection from a loading failure and traps nickname focus', async ({page}) => {
 await page.route('**/api/feature-flags',route => route.fulfill({json:{auth:true,editor:true}}));
 await page.route('**/api/auth/refresh',route => route.fulfill({json:{access_token:'fixture.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.fixture'}}));
 await page.route('**/api/account/me',route => route.fulfill({json:{user_id:fixtureId,nickname:'Design fixture',email:'fixture@example.invalid',created_at:'2026-10-05T00:00:00Z'}}));
 let fail = true;
 await page.route('**/api/account/tracks?**', route => fail ? route.fulfill({status:503,json:{error:'fixture'}}) : route.fulfill({json:{tracks:[],total:0}}));
 await page.goto('/account');
 await expect(page.getByText('Could not load your tracks. Please retry.',{exact:true})).toBeVisible();
 await expect(page.getByText("You don't have any tracks yet",{exact:true})).toHaveCount(0);
 fail=false; await page.getByRole('button',{name:'Retry loading tracks'}).click();
 await expect(page.getByText("You don't have any tracks yet",{exact:true})).toBeVisible();
 await page.screenshot({path:path.join(evidence,'account-1280.png'),fullPage:true,animations:'disabled'});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByRole('button',{name:'Edit Nickname',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Edit nickname'}); await expect(dialog).toBeVisible();
 await page.keyboard.press('Shift+Tab'); expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
 await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
 expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});



for (const viewport of [{width:1280,height:800},{width:390,height:844},{width:320,height:740}]) {
 test(`distance markers are a personal browser preference across segmented tracks at ${viewport.width}px`, async ({page, browserName},testInfo) => {
  await page.setViewportSize(viewport);
  let writes = 0;
  await page.route('**/api/tracks**', route => {
   if (route.request().method() === 'PATCH') {
    writes++;
    return route.fulfill({status:500,json:{error:'Unexpected API write'}});
   }
   if (new URL(route.request().url()).pathname.endsWith('/pois')) return route.fulfill({json:[]});
   return route.fulfill({json:{...fixtureTrack,is_owner:false,length_km:94,distance_markers_enabled:false,
    geom_geojson:{type:'MultiLineString',coordinates:[[[37,56],[37.001,56]],[[37.01,56],[38.5,56]]]}}});
  });
  await page.goto('/track/'+fixtureId+'?zoom=10&lat=56&lng=37.7');
  const display = page.locator('.track-name-block');
  await page.getByRole('button',{name:'More track actions',exact:true}).click();
  await expect(page.getByRole('region', {name:'Map display'})).toHaveCount(0);
  const toggle = display.getByRole('button', {name: /^Distance markers (On|Off)$/});
  const markers = page.locator('.km-label');
  await expect(page.getByRole('button',{name:'Route start',exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Route finish',exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Marker',exact:true})).toHaveCount(0);
  await expect.poll(() => markers.count()).toBeGreaterThan(0);
  expect(await page.locator('.km-label, .km-dot').evaluateAll(elements => elements.every(el => el.getAttribute('tabindex') !== '0' && el.getAttribute('alt') === ''))).toBe(true);
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await display.scrollIntoViewIfNeeded();
  await display.screenshot({path:testInfo.outputPath(`distance-markers-${viewport.width}-${browserName}.png`),animations:'disabled'});
  await toggle.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  const hintBox = await page.getByRole('tooltip').boundingBox();
  expect(hintBox!.x).toBeGreaterThanOrEqual(8);
  expect(hintBox!.x + hintBox!.width).toBeLessThanOrEqual(viewport.width - 8);
  expect(await page.getByRole('tooltip').evaluate(el => {
   const box = el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  const hintColor = await page.getByRole('tooltip').evaluate(el => getComputedStyle(el).backgroundColor);
  expect(hintColor).toBe(await page.evaluate(() => {
   const surface = document.createElement('span');
   surface.style.backgroundColor = 'var(--color-surface)';
   document.body.append(surface);
   const color = getComputedStyle(surface).backgroundColor;
   surface.remove(); return color;
  }));
  await page.getByRole('tooltip').click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await display.getByRole('button', {name:'Share track',exact:true}).focus();
  await expect(page.getByRole('tooltip')).toHaveText('Copy shareable link');
  expect(await page.getByRole('tooltip').evaluate(el => getComputedStyle(el).backgroundColor)).toBe(hintColor);
  await toggle.focus();
  await page.screenshot({path:testInfo.outputPath(`markers-toolbar-hint-${viewport.width}-${browserName}.png`),animations:'disabled'});
  await toggle.press('Escape');
  await expect(page.getByRole('tooltip')).not.toBeVisible();
  await expect(page.getByRole('button',{name:'More track actions',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'More track actions',exact:true}).click();
  await toggle.click();
  await expect(markers).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('trackly_distance_markers'))).toBe('false');
  await page.reload();
  await page.getByRole('button',{name:'More track actions',exact:true}).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(markers).toHaveCount(0);
  await toggle.focus();
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => markers.count()).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole('button',{name:'More track actions',exact:true}).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => markers.count()).toBeGreaterThan(0);
  expect(writes).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
}

for (const width of [1280, 390]) {
 test(`category tags share view and edit styles at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.route('**/api/tracks**', route => {
   if (new URL(route.request().url()).pathname.endsWith('/pois')) return route.fulfill({json:[]});
   return route.fulfill({json:{...fixtureTrack,is_owner:true,categories:['hiking','running'],auto_classifications:['Long Run']}});
  });
  await page.goto('/track/'+fixtureId);
  const nameEdit = page.getByRole('button',{name:'Edit track name',exact:true});
  await expect(nameEdit).toHaveClass(/track-action-button/);
  await nameEdit.click();
  const nameForm = page.locator('.name-edit-block');
  await expect(nameForm.locator('.track-action-button')).toHaveCount(2);
  await nameForm.screenshot({path:`${evidence}/review/name-actions-${width}.png`});
  await nameForm.getByRole('button',{name:'Cancel',exact:true}).click();
  const descriptionEdit = page.locator('.edit-description-btn');
  await expect(descriptionEdit).toHaveClass(/track-action-button/);
  await descriptionEdit.click();
  const descriptionForm = page.locator('.description-edit-block');
  await expect(descriptionForm.locator('.track-action-button')).toHaveCount(2);
  await descriptionForm.screenshot({path:`${evidence}/review/description-actions-${width}.png`});
  await descriptionForm.getByRole('button',{name:'Cancel',exact:true}).click();
  const categories = page.getByRole('region',{name:'Track categories',exact:true});
  await expect(categories.locator('.track-tag')).toHaveCount(2);
  await expect(categories.locator('input')).toHaveCount(0);
  const editAction = categories.getByRole('button',{name:'Edit categories',exact:true});
  await expect(editAction).toHaveClass(/ui-secondary/);
  const headingBox = await categories.locator('legend').boundingBox();
  const editBox = await editAction.boundingBox();
  const labelBox = await categories.locator('legend > span > span').boundingBox();
  expect(editBox!.x - labelBox!.x - labelBox!.width).toBeCloseTo(8, 0);
  expect(editBox!.height).toBeCloseTo(44, 3);
  expect(editBox!.width).toBeCloseTo(44, 3);
  // Verify hits near both edges of the real button, including the former pseudo-element area.
  for (const y of [2, 42]) await editAction.click({trial:true,position:{x:22,y}});
  await categories.scrollIntoViewIfNeeded();
  await categories.screenshot({path:`${evidence}/review/categories-view-${width}.png`});
  await categories.getByRole('button',{name:'Edit categories',exact:true}).click();
  await expect(categories.getByRole('checkbox')).toHaveCount(6);
  await expect(categories.getByRole('checkbox').first()).toBeFocused();
  await categories.getByRole('checkbox',{name:'Walking',exact:true}).check();
  await expect(categories.getByRole('button',{name:'Save categories',exact:true})).toBeEnabled();
  const saveAction = categories.getByRole('button',{name:'Save categories',exact:true});
  const cancelAction = categories.getByRole('button',{name:'Cancel',exact:true});
  await expect(saveAction).toHaveClass(/ui-primary/);
  await expect(cancelAction).toHaveClass(/ui-secondary/);
  const saveBox = await saveAction.boundingBox();
  const cancelBox = await cancelAction.boundingBox();
  expect(saveBox!.x).toBeCloseTo(headingBox!.x, 0);
  expect(saveBox!.y).toBeCloseTo(cancelBox!.y, 0);
  expect(saveBox!.height).toBeCloseTo(cancelBox!.height, 0);
  expect(cancelBox!.x - saveBox!.x - saveBox!.width).toBeCloseTo(12, 0);
  const option = categories.locator('.track-tag-option').first();
  expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await categories.screenshot({path:`${evidence}/review/categories-edit-${width}.png`});
  await categories.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(categories.locator('input')).toHaveCount(0);
  await expect(categories.locator('.track-tag')).toHaveText(['Hiking','Running']);
  await expect(categories.getByRole('button',{name:'Edit categories',exact:true})).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
}

for (const width of [1280, 390, 320]) {
 test(`elevation refresh aligns with chart controls at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.route('**/api/tracks**', route => {
   if (new URL(route.request().url()).pathname.endsWith('/pois')) return route.fulfill({json:[]});
   return route.fulfill({json:{...fixtureTrack,is_owner:true,elevation_profile:[100,220,120],slope_segments:[{distance_m:0,length_m:2500,slope_percent:3}]}});
  });
  await page.goto('/track/'+fixtureId);
  const refresh = page.getByRole('button',{name:'Recalculate elevation',exact:true});
  await refresh.scrollIntoViewIfNeeded();
  const controls = refresh.locator('..');
  const tabs = controls.locator('.chart-toggles');
  const refreshBox = await refresh.boundingBox();
  const tabsBox = await tabs.boundingBox();
  expect(Math.abs(refreshBox!.y + refreshBox!.height / 2 - tabsBox!.y - tabsBox!.height / 2)).toBeLessThan(1);
  expect(tabsBox!.x - refreshBox!.x - refreshBox!.width).toBeCloseTo(12, 0);
  const edit = page.getByRole('button',{name:'Edit categories',exact:true});
  const dimensions = (locator: typeof edit) => locator.evaluate(el => { const style = getComputedStyle(el); return [style.width,style.height,style.color,style.borderRadius]; });
  expect(await dimensions(refresh)).toEqual(await dimensions(edit));
  await expect(page.getByTestId('elevation-slope-toggle')).toBeVisible();
  await page.getByTestId('elevation-slope-toggle').click();
  await expect(page.getByTestId('elevation-slope-toggle')).toHaveClass(/active/);
  await controls.screenshot({path:`${evidence}/review/elevation-actions-${width}.png`});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
}

test('legacy automatic filter bounds do not hide uploaded routes on reload', async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('trackFiltersVue', JSON.stringify({categories:[],lengthRange:[0,50],elevationGainRange:[0,2000],slopeRange:[0,20],myTracks:false})));
 const requests: URL[] = [];
 await page.route('**/api/tracks?**', route => {
  const url = new URL(route.request().url()); requests.push(url);
  const restricted = ['min_length','max_length','elevation_gain_min','elevation_gain_max','slope_min','slope_max'].some(key => url.searchParams.has(key));
  return route.fulfill({json:{type:'FeatureCollection',features:restricted ? [] : [
   {type:'Feature',properties:{id:fixtureId,name:'Long route with descents',categories:['hiking'],length_km:128,elevation_gain:5000,slope_min:-30,slope_max:35},geometry:{type:'MultiLineString',coordinates:[[[37,56],[38,57]]]}},
   {type:'Feature',properties:{id:'unenriched',name:'Without elevation',categories:['walking'],length_km:1,elevation_gain:null,slope_min:null,slope_max:null},geometry:{type:'MultiLineString',coordinates:[[[37,56],[37.1,56.1]]]}}
  ]}});
 });
 await page.goto('/?zoom=7&lat=56.261660&lng=38.380737');
 await expect.poll(() => requests.length).toBeGreaterThan(0);
 await expect.poll(() => page.locator('.track-cluster-marker, .marker-cluster').count()).toBeGreaterThan(0);
 await expect(page.getByText('No tracks match these filters')).toHaveCount(0);
 await page.reload();
 await expect.poll(() => page.locator('.track-cluster-marker, .marker-cluster').count()).toBeGreaterThan(0);
 expect(requests.every(url => !url.searchParams.has('slope_min') && !url.searchParams.has('max_length') && !url.searchParams.has('elevation_gain_max'))).toBe(true);
 await page.goto('/?zoom=12&lat=56&lng=37');
 await expect.poll(() => page.locator('.leaflet-overlay-pane canvas').count()).toBeGreaterThan(0);
});

for (const width of [1280, 390, 320]) {
 test(`filter rows keep alignment and range values at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.route('**/api/tracks?**', route => route.fulfill({json:{type:'FeatureCollection',features:[
   {type:'Feature',properties:{id:fixtureId,name:'Filter layout',categories:['hiking','running'],length_km:10,elevation_gain:933,slope_min:0,slope_max:10.7},geometry:{type:'MultiLineString',coordinates:[[[37,56],[37.1,56.1]]]}}
  ]}}));
  await page.goto('/?zoom=7&lat=56&lng=37');
  if (width < 640) await page.getByRole('button',{name:'Show filters',exact:true}).click();
  const panel = page.getByRole('group',{name:'Track filters'});
  await expect(panel).toBeVisible();
  expect(await panel.locator('.panel-title').evaluate(el=>{const box=el.getBoundingClientRect();return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));})).toBe(true);
  const rows = panel.locator('.category-checkboxes .track-tag-option');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
   const box = (await row.boundingBox())!;
   const check = (await row.locator('input').boundingBox())!;
   const text = (await row.locator('span').boundingBox())!;
   expect(text.x - check.x - check.width).toBeCloseTo(8,0);
   expect(Math.abs(check.y + check.height / 2 - box.y - box.height / 2)).toBeLessThan(1);
   expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(panel.locator('.slider-tooltip')).toHaveCount(0);
  await expect(panel.locator('.filter-range-value')).toHaveCount(3);
  await expect(panel.locator('.slider-target')).toHaveCount(3);
  await expect(panel.locator('.slider-handle')).toHaveCount(6);
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(await panel.evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.mouse.move(0,843);
  await panel.screenshot({path:`${evidence}/review/filter-layout-${width}.png`,animations:'disabled'});
 });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
 test(`cluster camera remains continuous with ${reducedMotion} motion`, async ({page}) => {
  await page.emulateMedia({reducedMotion});
  await page.route('**/api/tracks?**', route => route.fulfill({json:{type:'FeatureCollection',features:[0,1].map(index => ({
   type:'Feature',properties:{id:`cluster-${index}`,name:`Cluster route ${index}`,categories:['hiking'],length_km:5},
   geometry:{type:'MultiLineString',coordinates:[[[37+index*0.04,56+index*0.03],[37.01+index*0.04,56.01+index*0.03]]]}
  }))}}));
  await page.goto('/?zoom=7&lat=56.02&lng=37.02');
  const cluster = page.locator('.marker-cluster');
  await expect(cluster).toHaveCount(1);
  await page.evaluate(() => {
   const result = {frames:[] as string[],blankFrames:0};
   window.__clusterMotion = result;
   const start = performance.now();
   const sample = () => {
    result.frames.push([...document.querySelectorAll('.leaflet-tile-container')].map(el=>getComputedStyle(el).transform).join('|'));
    if (!document.querySelector('.marker-cluster,.track-cluster-marker,.leaflet-overlay-pane canvas')) result.blankFrames++;
    if (performance.now()-start < 1200) requestAnimationFrame(sample);
    else window.__clusterMotionDone = true;
   };
   requestAnimationFrame(sample);
  });
  await cluster.click();
  await page.waitForFunction(()=>window.__clusterMotionDone);
  const motion = await page.evaluate(()=>window.__clusterMotion);
  expect(motion.blankFrames).toBe(0);
  if (reducedMotion === 'no-preference') expect(new Set(motion.frames).size).toBeGreaterThan(5);
  else expect(new Set(motion.frames).size).toBeLessThanOrEqual(3);
  await expect.poll(()=>page.locator('.leaflet-overlay-pane canvas').count()).toBeGreaterThan(0);
  await expect.poll(()=>Number(new URL(page.url()).searchParams.get('lng'))).toBeGreaterThan(37.023);
  expect(Number(new URL(page.url()).searchParams.get('lng'))).toBeLessThan(37.027);
 });
}


test('heatmap toggle draws API points and removes the layer when disabled', async ({page}) => {
 await page.route('**/api/tracks/heatmap?**', route => route.fulfill({json:[{lat:56,lon:37,weight:10}]}));
 await page.goto('/?zoom=10&lat=56&lng=37');
 if (page.viewportSize()!.width < 640) await page.getByRole('button',{name:'Show filters',exact:true}).click();
 await page.getByRole('button',{name:'Toggle filter options'}).click();
 const toggle = page.getByLabel('Heatmap layer', {exact:true});
 await toggle.check();
 await expect(page.locator('canvas.leaflet-heatmap-layer')).toHaveCount(1);
 await toggle.uncheck();
 await expect(page.locator('canvas.leaflet-heatmap-layer')).toHaveCount(0);
});


test('omits filter options without data instead of disabled no-data entries', async ({page}) => {
 await page.route('**/api/tracks?**', route => route.fulfill({json:{type:'FeatureCollection',features:[{type:'Feature',properties:{id:fixtureId,categories:['hiking'],length_km:5},geometry:{type:'MultiLineString',coordinates:[[[37,56],[37.01,56.01]]]}}]}}));
 await page.goto('/?zoom=10&lat=56&lng=37');
 if (page.viewportSize()!.width < 640) await page.getByRole('button',{name:'Show filters',exact:true}).click();
 await page.getByRole('button',{name:'Toggle filter options'}).click();
 await expect(page.locator('#show-length')).toBeVisible();
 await expect(page.locator('#show-elevation')).toHaveCount(0);
 await expect(page.locator('#show-slope')).toHaveCount(0);
 await expect(page.getByText('(no data)', {exact:true})).toHaveCount(0);
});

for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1280,height:800}]) {
 test(`home panels preserve import and search with recovery at ${viewport.width}x${viewport.height}`, async ({page}) => {
  await page.setViewportSize(viewport);
  await page.route(/^https?:\/\/(?!localhost:81(?:\/|$))/, route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'}));
  let searchFailed = true;
  let uploads = 0;
  await page.route('**/api/**', route => {
   const url = new URL(route.request().url());
   if (url.pathname === '/api/feature-flags') return route.fulfill({json:{auth:false,editor:true}});
   if (url.pathname === '/api/tracks/search') return searchFailed ? route.fulfill({status:503,json:{error:'Unavailable'}}) : route.fulfill({json:[]});
   if (url.pathname === '/api/tracks/upload') { uploads++; return route.fulfill({status:201,json:{id:fixtureId}}); }
   return route.fulfill({json:{type:'FeatureCollection',features:[]}});
  });
  await page.goto('/');
  const filters = page.getByRole('group',{name:'Track filters',exact:true});
  const upload = page.getByRole('button',{name:'Upload file',exact:true});
  if (viewport.width <= 640) await page.getByRole('button',{name:'Show filters',exact:true}).click();
  await expect(filters).toBeVisible();
  await expect(page.getByRole('button',{name:'Upload a file',exact:true})).toBeVisible();
  await expect(filters.getByRole('button',{name:'Create route',exact:true})).toBeVisible();
  await page.screenshot({path:path.join(evidence,`home-filters-${viewport.width}.png`),animations:'disabled'});
  await upload.click();
  await expect(filters).not.toBeVisible();
  await page.getByLabel('Choose GPX or KML track').setInputFiles({name:'retained.gpx',mimeType:'application/gpx+xml',buffer:Buffer.from('<gpx/>')});
  await page.getByRole('textbox',{name:'Track name',exact:true}).fill('Preserved import');
  await page.getByRole('checkbox',{name:'Walking',exact:true}).check();
  const collapse = page.getByRole('button',{name:'Collapse upload form',exact:true});
  await expectReachable(collapse);
  await collapse.click();
  await expect(upload).toBeFocused();
  await page.getByRole('button',{name:'Show filters',exact:true}).click();
  await expect(filters).toBeVisible();
  await upload.click();
  await expect(filters).not.toBeVisible();
  await expect(page.getByRole('textbox',{name:'Track name',exact:true})).toHaveValue('Preserved import');
  await expect(page.getByRole('checkbox',{name:'Walking',exact:true})).toBeChecked();
  await page.setViewportSize(viewport.width < 640 ? {width:844,height:390} : {width:390,height:844});
  await expectReachable(collapse);
  await collapse.click();
  await expect(upload).toBeFocused();
  const search = page.getByRole('button',{name:'Search tracks',exact:true});
  await search.click();
  const dialog = page.getByRole('dialog',{name:'Search tracks',exact:true});
  await dialog.getByRole('textbox').fill('Лес');
  await expect(dialog.getByRole('status')).toHaveText('Could not search tracks. Please retry.');
  await expect(dialog.getByText(/No tracks match/)).toHaveCount(0);
  searchFailed = false;
  await dialog.getByRole('button',{name:'Retry search',exact:true}).click();
  await expect(dialog.getByText('No tracks match "Лес".',{exact:true})).toBeVisible();
  await expectReachable(dialog.getByRole('button',{name:/Cancel/}));
  await page.setViewportSize(viewport);
  const cancel = dialog.getByRole('button',{name:/Cancel/});
  await expectReachable(cancel);
  await expect(dialog.getByText('No tracks match "Лес".',{exact:true})).toBeInViewport({ratio:1});
  await expect(page.locator('.map-filter-control')).toBeHidden();
  await expect(cancel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const {default:AxeBuilder}=await import('@axe-core/playwright');
  const wcag = await new AxeBuilder({page}).include('.search-modal').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  expect(wcag.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await page.screenshot({path:path.join(evidence,`home-search-${viewport.width}.png`),animations:'disabled'});
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  expect(await page.locator('.map-controls-overlay').evaluate(el => el.closest('[inert]') !== null)).toBe(true);
  await dialog.getByRole('button',{name:/Cancel/}).click();
  await expect(search).toBeFocused();
  await search.click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Лес');
  await dialog.getByRole('button',{name:'Clear search query',exact:true}).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('');
  await dialog.getByRole('button',{name:/Cancel/}).click();
  await upload.click();
  await expect(page.getByRole('textbox',{name:'Track name',exact:true})).toHaveValue('Preserved import');
  await page.setViewportSize(viewport);
  await expectReachable(collapse);
  await page.screenshot({path:path.join(evidence,`home-upload-${viewport.width}.png`),animations:'disabled'});
  await page.getByRole('button',{name:'Upload track',exact:true}).click();
  await expect(page.getByText('Track uploaded successfully!',{exact:true})).toBeVisible();
  expect(uploads).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
 });
}

for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1280,height:800}]) {
 for (const owner of [false,true]) {
  test(`details hierarchy ${owner ? 'owner' : 'guest'} at ${viewport.width}px`, async ({page}) => {
   await page.setViewportSize(viewport);
   const longName = 'A long route beside the river and through the forest '.repeat(4);
   await page.route('**/api/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/feature-flags') return route.fulfill({json:{auth:false,editor:true}});
    if (pathname.endsWith('/pois') || pathname.endsWith('/distance-markers')) return route.fulfill({json:[]});
    if (pathname.includes(fixtureId)) return route.fulfill({json:{...fixtureTrack,name:longName,description:'',is_owner:owner,elevation_gain:null,elevation_up:null,elevation_loss:null}});
    return route.fulfill({json:{type:'FeatureCollection',features:[]}});
   });
   await page.goto('/track/'+fixtureId);
   const panel=page.locator('.track-detail-flyout');
   await expect(panel.getByRole('heading',{name:longName,exact:true})).toBeVisible();
   const close=panel.getByRole('button',{name:'Close panel',exact:true});
   await expect(close).toBeInViewport({ratio:1});
   await expect(panel.locator('.basic-info-grid')).toBeInViewport({ratio:1});
   expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
   await expectReachable(close);
   const sheetTop = (await panel.boundingBox())!.y;
   for (const name of ['Route start', 'Route finish']) {
    const marker = page.getByRole('button',{name,exact:true});
    await expect.poll(async () => {
     const box = await marker.boundingBox();
     return box !== null && box.y > 0 && box.y + box.height <= sheetTop;
    }).toBe(true);
   }
   await expectReachable(page.locator('.leaflet-control-attribution a[href*="openstreetmap.org/copyright"]'));
   await page.screenshot({path:path.join(evidence,`detail-evidence/details-${owner ? 'owner' : 'guest'}-${viewport.width}.png`),animations:'disabled'});
   await expect(panel.getByText('No description added yet',{exact:true})).toHaveCount(0);
   await expect(panel.getByRole('button',{name:'Add description',exact:true})).toHaveCount(owner ? 1 : 0);
   await expect(panel.getByRole('button',{name:'Share track',exact:true})).toContainText('Share');
   await expect(panel.getByRole('button',{name:'Delete track',exact:true})).toBeHidden();
   const more=panel.getByRole('button',{name:'More track actions',exact:true});
   await more.focus(); await more.press('Enter');
   await expect(panel.getByRole('button',{name:'Export GPX',exact:true})).toBeVisible();
   if (owner) await expect(panel.getByRole('button',{name:'Delete track',exact:true})).toBeVisible();
   if (viewport.width <= 390) {
    const {default:AxeBuilder}=await import('@axe-core/playwright');
    const result=await new AxeBuilder({page}).include('.track-detail-flyout').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
   }
   await panel.getByRole('button',{name:'Export GPX',exact:true}).focus();
   await page.keyboard.press('Escape');
   await expect(page).toHaveURL(new RegExp('/track/'+fixtureId+'$'));
   await expect(panel.getByRole('button',{name:'Export GPX',exact:true})).toBeHidden();
   await expect(more).toBeFocused();
   await close.focus(); await page.keyboard.press('Enter');
   await expect(panel).toHaveCount(0);
  });
 }
}

for (const width of [320,390]) {
 test(`account keyboard links and loaded search scope at ${width}px`, async ({page,browserName}) => {
  await page.setViewportSize({width,height:844});
  await page.route('**/api/**', route => {
   const url=new URL(route.request().url());
   if(url.pathname==='/api/feature-flags')return route.fulfill({json:{auth:true,editor:true}});
   if(url.pathname==='/api/auth/refresh')return route.fulfill({json:{access_token:'fixture.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.fixture'}});
   if(url.pathname==='/api/account/me')return route.fulfill({json:{user_id:fixtureId,nickname:'Design fixture',email:'fixture@example.invalid',created_at:'2026-10-05T00:00:00Z'}});
   if(url.pathname==='/api/account/tracks')return route.fulfill({json:{tracks:url.searchParams.get('offset')==='0' ? [{...fixtureTrack,name:'River route'},{...fixtureTrack,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'Forest route'}] : [{...fixtureTrack,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',name:'Mountain route'}],total:3}});
   if(url.pathname.endsWith('/pois'))return route.fulfill({json:[]});
   if(url.pathname.includes(fixtureId))return route.fulfill({json:{...fixtureTrack,name:'River route'}});
   return route.fulfill({json:{type:'FeatureCollection',features:[]}});
  });
  await page.goto('/account');
  const river=page.getByRole('link',{name:/River route/});
  await expect(river).toHaveAttribute('href','/track/'+fixtureId);
  await page.getByRole('checkbox',{name:'Select River route',exact:true}).check();
  await page.getByRole('checkbox',{name:'Select Forest route',exact:true}).check();
  await expect(page.getByRole('button',{name:'Toggle visibility (2)',exact:true})).toBeVisible();
  await page.getByRole('textbox',{name:'Search tracks',exact:true}).fill('Mountain');
  await expect(page.getByText('1 track not loaded yet.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Load more tracks to search',exact:true}).click();
  await expect(page.getByRole('link',{name:/Mountain route/})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText:'Searching all 3 tracks.'})).toBeVisible();
  await page.getByRole('textbox',{name:'Search tracks',exact:true}).fill('');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  const {default:AxeBuilder}=await import('@axe-core/playwright');
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await page.screenshot({path:path.join(evidence,`detail-evidence/account-${width}.png`),fullPage:true,animations:'disabled'});
  await river.focus();
  // WebKit uses Option+Tab to include links in its native tab order.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab');
  await expect(river).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp('/track/'+fixtureId+'$'));
 });
}


test('home empty map offers available actions when editor is disabled', async ({page}) => {
 await page.setViewportSize({width:320,height:568});
 await page.route(/^https?:\/\/(?!localhost:81(?:\/|$))/, route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'}));
 await page.route('**/api/**', route => route.fulfill({json:new URL(route.request().url()).pathname === '/api/feature-flags' ? {auth:false,editor:false} : {type:'FeatureCollection',features:[]}}));
 await page.goto('/');
 const showFilters = page.getByRole('button',{name:'Show filters',exact:true});
 await expect(showFilters).toHaveText('Filters');
 await expectReachable(showFilters);
 await showFilters.click();
 await expect(page.getByText('No tracks here yet',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Create route',exact:true})).toHaveCount(0);
 await expect(page.getByText(/Create Track/)).toHaveCount(0);
 await page.getByRole('button',{name:'Upload a file',exact:true}).click();
 await expect(page.getByRole('button',{name:'Collapse upload form',exact:true})).toBeVisible();
 await expect(page.getByRole('group',{name:'Track filters',exact:true})).toHaveCount(0);
});

test('home retains selected filters while opening upload and returning', async ({page}) => {
 await page.setViewportSize({width:320,height:568});
 await page.route(/^https?:\/\/(?!localhost:81(?:\/|$))/, route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'}));
 await page.route('**/api/**', route => route.fulfill({json:new URL(route.request().url()).pathname === '/api/feature-flags' ? {auth:false,editor:true} : {type:'FeatureCollection',features:[
  {type:'Feature',properties:{id:fixtureId,name:'Filter preservation',categories:['hiking','running'],length_km:10},geometry:{type:'MultiLineString',coordinates:[[[37,56],[37.1,56.1]]]}}
 ]}}));
 await page.goto('/?zoom=7&lat=56&lng=37');
 const showFilters = page.getByRole('button',{name:'Show filters',exact:true});
 await showFilters.click();
 const hiking = page.getByRole('checkbox',{name:'Hiking',exact:true});
 await hiking.check();
 await expect(hiking).toBeChecked();
 await page.getByRole('button',{name:'Upload file',exact:true}).click();
 await expect(page.getByRole('group',{name:'Track filters',exact:true})).toHaveCount(0);
 await showFilters.click();
 await expect(hiking).toBeChecked();
 await page.getByRole('button',{name:'Collapse filters',exact:true}).click();
 await expect(showFilters).toBeFocused();
 await expect(page.getByRole('button',{name:'Upload file',exact:true})).toHaveText('Upload file');
});

for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1280,height:800}]) {
 test(`viewer follows a segmented profile and retains its pin at ${viewport.width}px`,async({page},info)=>{
  await page.setViewportSize(viewport);
  let mode = '';
  await page.route('**/api/tracks**',route=>{
   const url = new URL(route.request().url());
   if (url.pathname.endsWith('/pois')) return route.fulfill({json:[{name:'Forest spring',description:'Rest stop',geom:{type:'Point',coordinates:[37.835,56.055]}}]});
   if (url.pathname.endsWith(fixtureId)) mode = url.searchParams.get('mode') ?? '';
   return route.fulfill({json:{...fixtureTrack, length_km:3, is_owner:false, duration_seconds:null,
    geom_geojson:{type:'MultiLineString',coordinates:[[[37.83,56.04],[37.83,56.05]],[[37.85,56.05],[37.85,56.06],[37.85,56.05]]]},
    elevation_profile:[100,120,400,410,395], elevation_gain:30, elevation_loss:15, time_data:null}});
  });
  await page.goto('/track/'+fixtureId);
  const surface=page.locator('.elevation-chart-container');
  await expect(surface).toBeVisible();
  expect(mode).toBe('profile');
  const summary=page.locator('.basic-info-grid');
  const initial=await summary.innerText();
  const output=page.getByTestId('profile-position');
  await surface.press('Home');
  await expect(output).toContainText('0.00 km');
  await surface.press('ArrowRight');
  await surface.press('ArrowRight');
  await surface.press('ArrowRight');
  await surface.press('Enter');
  await expect(output).toContainText('Pinned');
  await expect(output).toContainText('2.00 km');
  await expect(output).toContainText('410 m');
  await expect(output).toContainText('+30 m');
  const marker=page.locator('.marker-tooltip');
  await expect(marker).toContainText('410 m');
  await expect(marker).toContainText('2.00 km');
  expect(await summary.innerText()).toBe(initial);
  const place = page.getByRole('button',{name:'Forest spring'});
  await place.focus();
  await place.press('Enter');
  await expect(page.getByText('Rest stop',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to track',exact:true}).click();
  await expect(output).toContainText('410 m');
  await page.getByRole('button',{name:'Hide profile',exact:true}).click();
  await expect(surface).toBeHidden();
  await page.setViewportSize({width:viewport.height,height:viewport.width});
  await page.getByRole('button',{name:'Show profile',exact:true}).click();
  await expect(output).toContainText('410 m');
  await expect(page.locator('.profile-pin')).toBeInViewport({ratio:1});
  await page.setViewportSize(viewport);
  await surface.scrollIntoViewIfNeeded();
  await expect(page.locator('.profile-pin')).toBeInViewport({ratio:1});
  await expect.poll(async () => {
   const box = await page.locator('.profile-pin').boundingBox();
   const sheet = await page.locator('.track-detail-flyout').boundingBox();
   return box && sheet && box.y + box.height <= sheet.y;
  }).toBe(true);
  await page.screenshot({path:info.outputPath('profile.png'), animations:'disabled'});
  await surface.press('Escape');
  await expect(marker).toHaveCount(0);
  await surface.press('End');
  await expect(output).toContainText('3.00 km');
  await expect(output).toContainText('395 m');
  const canvas = surface.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  const bounds = await canvas.boundingBox();
  const p = {x:Math.round(bounds!.width*0.68),y:Math.round(bounds!.height*0.5)};
  if (info.project.use.hasTouch) await canvas.tap({position:p});
  else {await canvas.hover({position:p}); await canvas.click({position:p});}
  await expect(output).toContainText('Pinned');
  await expect(marker).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  if(viewport.width<760) expect((await page.locator('.track-detail-flyout').first().boundingBox())!.y).toBeGreaterThan(64);
 });
}

for (const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1280,height:800}]) {
 test(`editor exposes loading and retry without losing the map at ${viewport.width}px`, async ({page},info) => {
  await page.setViewportSize(viewport);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route('**/api/tracks/'+fixtureId+'**',async route => {
   if (++attempts === 1) {
    await pending;
    return route.fulfill({status:503,json:{error:'Track temporarily unavailable'}});
   }
   return route.fulfill({json:{...fixtureTrack,is_owner:true,origin:'drawn',source:'drawn'}});
  });
  await page.goto('/tracks/'+fixtureId+'/edit');
  try {
   await expect(page.getByRole('status').filter({hasText:'Loading track'})).toBeVisible();
  } finally { release(); }
  const retry=page.getByRole('button',{name:'Retry loading track',exact:true});
  await expectReachable(retry);
  await expectReachable(page.getByTestId('top-alert-error'));
  await expect(page.getByTestId('top-bar-track-name')).toHaveText('Track unavailable');
  await expect(page.getByTestId('editor-profile')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('editor-load-error.png'),animations:'disabled'});
  await retry.click();
  await expect(page.getByTestId('top-bar-track-name')).toHaveText(fixtureTrack.name);
  await expect(retry).toHaveCount(0);
  await expect(page.getByTestId('top-alert-error')).toHaveCount(0);
  expect((await page.getByTestId('editor-map-region').boundingBox())!.height).toBeGreaterThan(100);
 });
 test(`editor summary keeps all three metrics aligned at ${viewport.width}px with and without a pane`, async ({page},info) => {
  await page.setViewportSize(viewport);
  await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,
   is_owner:true, origin:'drawn', source:'drawn', length_km:6.48,
   geom_geojson:{type:'LineString',coordinates:[[37.82,56.04],[37.83,56.05],[37.84,56.04]]},
   elevation_profile:[100,1510,100], elevation_gain:1410,
  }}));
  await page.route('**/api/elevation/preview',route=>route.fulfill({json:{elevation_profile:[100,1510,100],elevation_gain:1410,elevation_loss:1410,elevation_min:100,elevation_max:1510}}));
  await page.goto('/tracks/'+fixtureId+'/edit');
  const profile=page.getByTestId('editor-profile');
  const metrics=profile.locator('dl > div');
  await expect(metrics).toHaveCount(3);
  await expect(profile.getByText('+1410 m',{exact:true})).toBeVisible();
  const aligned = async () => {
   const positions=await metrics.evaluateAll(items=>items.map(item=>item.getBoundingClientRect().top));
   expect(Math.max(...positions)-Math.min(...positions),'Metric labels and values must share one row').toBeLessThanOrEqual(1);
   await expectUnclipped(profile.locator('dl'));
   await expectReachable(page.getByTestId('editor-profile-toggle'));
   expect((await page.getByTestId('editor-profile-toggle').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  };
  await aligned();
  if(viewport.width>=760) {
   await page.getByTestId('edit-track-details').click();
   await aligned();
  }
  await page.screenshot({path:info.outputPath('editor-summary.png'),animations:'disabled'});
 });
}

test('editor explains public saving and keeps coordinate fields within the pane', async ({page}) => {
 await page.setViewportSize({width:390,height:844});
 await page.goto('/tracks/new');
 await expect(page.getByTestId('edit-track-details')).toContainText('Public on save');
 const controls=await addCoordinateRoute(page);
 await expect(page.getByTestId('top-bar-save')).toHaveAccessibleDescription('Public on save');
 await expect(controls).toContainText('3 anchors');
 for(const field of [page.getByLabel('Latitude',{exact:true}),page.getByLabel('Longitude',{exact:true}),page.getByLabel('Point number',{exact:true})]) {
  await field.scrollIntoViewIfNeeded();
  await expectUnclipped(field);
  const bounds=await field.boundingBox();
  const panel=await page.getByTestId('track-editor-left-panel').boundingBox();
  expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(panel!.x+panel!.width-12);
 }
});

test('editor profile keeps pinned readout and axes visible above the recording notice at 320px',async ({page}) => {
 await page.setViewportSize({width:320,height:568});
 await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,is_owner:true,length_km:96.48,recorded_at:'2026-10-05T00:00:00Z',elevation_profile:[100,240,1510]}}));
 await page.goto('/tracks/'+fixtureId+'/edit');
 await page.getByTestId('editor-profile-toggle').click();
 const slider=page.getByRole('slider',{name:'Explore elevation along route',exact:true});
 await slider.press('End'); await slider.press('Enter');
 await expectUnclipped(slider.locator('..'));
 await expectReachable(page.getByTestId('profile-unpin'));
});

async function installEditorAnchorProbe(page: Page) {
 await page.addInitScript(()=>{
   const arcs=new Map<HTMLCanvasElement, {x:number;y:number}[]>();
   const originalArc=CanvasRenderingContext2D.prototype.arc;
   const originalClear=CanvasRenderingContext2D.prototype.clearRect;
   CanvasRenderingContext2D.prototype.clearRect=function(...args) { arcs.set(this.canvas,[]); return originalClear.apply(this,args); };
   CanvasRenderingContext2D.prototype.arc=function(...args) {
    if(args[2]>=5 && args[2]<=12) {
     const point=new DOMPoint(args[0],args[1]).matrixTransform(this.getTransform());
     const points=arcs.get(this.canvas)??[]; points.push({x:point.x,y:point.y}); arcs.set(this.canvas,points);
    }
    return originalArc.apply(this,args);
   };
   Object.assign(window,{__editorAnchorPositions:()=>Array.from(arcs.entries()).flatMap(([canvas,points])=>{
    if(!canvas.closest('.editor-map-region')) return [];
    const box=canvas.getBoundingClientRect();
    return points.map(point=>({x:box.x+point.x*box.width/canvas.width,y:box.y+point.y*box.height/canvas.height}));
   })});
  });
}

async function useBuiltEditorGraphs(page: Page) {
 await page.route('**/graphs/**',async route=>{
  const file=path.join(build,new URL(route.request().url()).pathname);
  await route.fulfill({body:await readFile(file),contentType:file.endsWith('.json')?'application/json':'application/octet-stream'});
 });
 await page.route('**/api/elevation/preview',route=>route.fulfill({json:{elevation_profile:[100,1510,100],elevation_gain:1410,elevation_loss:1410,elevation_min:100,elevation_max:1510}}));
}

const overlapArea=(a:{x:number;y:number;width:number;height:number},b:{x:number;y:number;width:number;height:number})=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));

for (const viewport of [{width:568,height:320},{width:640,height:360},{width:667,height:375},{width:740,height:360},{width:768,height:360},{width:812,height:375},{width:844,height:390}]) {
 test(`editor landscape route and tools stay clear with profile and GPS explanation at ${viewport.width}px`,async({page},info)=>{
  await page.setViewportSize(viewport);
  await installEditorAnchorProbe(page);
  await useBuiltEditorGraphs(page);
  await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,is_owner:true,recorded_at:'2026-10-05T00:00:00Z',length_km:6.48,elevation_profile:[100,1510,100],elevation_gain:1410}}));
  await page.goto('/tracks/'+fixtureId+'/edit');
  await expect(page.getByTestId('auto-coverage')).toHaveText('Dmitrov–Pravdinsky, Moscow region');
  await page.getByTestId('editor-profile-toggle').click();
  for(const expanded of [false,true]) {
   if(expanded) await page.getByText('GPS recording · route edits save a copy',{exact:true}).click();
   await expectReachable(page.getByRole('button',{name:'Fit route',exact:true}));
   await expectReachable(page.getByRole('button',{name:'Details',exact:true}));
   const fit=await page.getByRole('button',{name:'Fit route',exact:true}).boundingBox();
   for(const blocker of [page.getByTestId('editor-left-rail'),page.getByTestId('left-rail-redo')]) expect(overlapArea(fit!, (await blocker.boundingBox())!)).toBe(0);
   await expectEditorAnchorsVisible(page);
   await page.screenshot({path:info.outputPath(expanded?'editor-gps-open.png':'editor-profile.png'),animations:'disabled'});
  }
 });
}

test.describe('editor touch profile',()=>{
 test.use({hasTouch:true});
for (const viewport of [{width:568,height:320},{width:640,height:360},{width:844,height:390}]) {
 test(`editor pinned elevation and GPS explanation stay clear at ${viewport.width}px`,async({page},info)=>{
  await page.setViewportSize(viewport);
  await installEditorAnchorProbe(page);
  await useBuiltEditorGraphs(page);
  await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,is_owner:true,recorded_at:'2026-10-05T00:00:00Z',length_km:6.48,elevation_profile:[100,1510,100],elevation_gain:1410}}));
  await page.goto('/tracks/'+fixtureId+'/edit');
  await expect(page.getByTestId('auto-coverage')).toHaveText('Dmitrov–Pravdinsky, Moscow region');
  await page.getByTestId('editor-profile-toggle').click();
  const slider=page.getByRole('slider',{name:'Explore elevation along route'});
  await slider.tap();
  await expect(page.getByTestId('profile-unpin')).toBeVisible();
  await expectEditorAnchorsVisible(page);
  await page.getByText('GPS recording · route edits save a copy',{exact:true}).click();
  const explanation=page.getByText('Editing details keeps the original measurements.',{exact:true});
  await expectReachable(explanation);
  await expectReachable(slider);
  await expect(page.getByTestId('profile-unpin')).toBeVisible();
  expect(overlapArea((await explanation.boundingBox())!,(await slider.boundingBox())!)).toBe(0);
  await expectEditorAnchorsVisible(page);
  await page.screenshot({path:info.outputPath('editor-pinned-gps.png'),animations:'disabled'});
  await page.getByTestId('edit-track-details').click();
  await page.getByTestId('track-name-input').fill('Pinned route with local edits');
  await page.getByRole('button',{name:'Close panel',exact:true}).click();
  const draft=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('trackly_draft:'+id)??'null'),fixtureId);
  await expect.poll(async()=>(await draft())?.track?.name).toBe('Pinned route with local edits');
  const beforePan=(await draft()).timestamp;
  const map=(await page.locator('.editor-map-region .leaflet-container').boundingBox())!;
  const heading=(await page.locator('.editor-heading').boundingBox())!;
  const tools=(await page.getByTestId('editor-left-rail').boundingBox())!;
  const start={x:map.x+map.width*0.85,y:(heading.y+heading.height+tools.y)/2};
  await page.mouse.move(start.x,start.y);
  await page.mouse.down();
  await page.mouse.move(start.x-40,start.y,{steps:10});
  await page.mouse.up();
  await expect.poll(async()=>(await draft())?.timestamp).not.toBe(beforePan);
  const manual=await draft();
  await page.getByText('GPS recording · route edits save a copy',{exact:true}).click();
  await page.getByTestId('editor-profile-toggle').click();
  await expect.poll(async()=>(await draft())?.timestamp).not.toBe(manual.timestamp);
  const after=(await draft()).editingState.viewport;
  expect(after.zoom).toBe(manual.editingState.viewport.zoom);
  // Leaflet rounds the center to pixels when the map viewport is resized.
  const pixelsPerDegree=256*2**after.zoom/360;
  expect(Math.abs(after.lng-manual.editingState.viewport.lng)*pixelsPerDegree).toBeLessThan(1);
  expect(Math.abs(after.lat-manual.editingState.viewport.lat)*pixelsPerDegree/Math.cos(after.lat*Math.PI/180)).toBeLessThan(1);

 });
}

});

test('editor expanded metrics never touch the toggle at 320px with a large ascent',async({page})=>{
 await page.setViewportSize({width:320,height:568});
 await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,is_owner:true,length_km:6.48,elevation_profile:[100,1510,100],elevation_gain:1410}}));
 await page.route('**/api/elevation/preview',route=>route.fulfill({json:{elevation_profile:[100,1510,100],elevation_gain:1410,elevation_loss:1410,elevation_min:100,elevation_max:1510}}));
 await page.goto('/tracks/'+fixtureId+'/edit');
 await page.getByTestId('editor-profile-toggle').click();
 const toggle=page.getByTestId('editor-profile-toggle');
 const metrics=page.getByTestId('editor-profile').locator('dl');
 await expect(metrics).toContainText('+1410 m');
 expect(overlapArea((await toggle.boundingBox())!, (await metrics.boundingBox())!)).toBe(0);
 const metricBoxes=await metrics.locator('dd').evaluateAll(elements=>elements.map(e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height};}));
 for(const metric of metricBoxes) expect(overlapArea(metric,(await toggle.boundingBox())!)).toBe(0);
});

test('editor drawn route remains visible when Points opens without fitting ordinary drawing',async({page})=>{
 await page.setViewportSize({width:320,height:568});
 await installEditorAnchorProbe(page);
 await page.goto('/tracks/new');
 await page.getByTestId('top-bar-switch-to-manual').click();
 await page.getByTestId('editor-map-region').click({position:{x:50,y:110}});
 await page.getByTestId('editor-map-region').click({position:{x:235,y:270}});
 await page.getByTestId('route-points').click();
 await expectEditorAnchorsVisible(page);
});

test('editor manual camera survives panel layout after drawing',async({page})=>{
 await page.setViewportSize({width:320,height:568});
 await page.goto('/tracks/new');
 await page.getByTestId('top-bar-switch-to-manual').click();
 await page.getByTestId('editor-map-region').click({position:{x:50,y:110}});
 await page.getByTestId('editor-map-region').click({position:{x:235,y:270}});
 const draft=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trackly_draft')??'null'));
 await expect.poll(async()=>(await draft())?.timestamp).toBeTruthy();
 const initial=(await draft()).timestamp;
 await moveCamera(page);
 await expect.poll(async()=>(await draft())?.timestamp).not.toBe(initial);
 const before=await draft();
 await page.getByTestId('route-points').click();
 await expect.poll(async()=>(await draft())?.timestamp).not.toBe(before.timestamp);
 const after=(await draft()).editingState.viewport;
 expect(after.zoom).toBe(before.editingState.viewport.zoom);
 expect(after.lat).toBeCloseTo(before.editingState.viewport.lat,4);
 expect(after.lng).toBeCloseTo(before.editingState.viewport.lng,4);
});

for(const viewport of [{width:1280,height:800},{width:320,height:568}]) {
 test(`editor coverage can be read in full at ${viewport.width}px`,async({page})=>{
  await page.setViewportSize(viewport);
  await useBuiltEditorGraphs(page);
  await page.goto('/tracks/new');
  const coverage=page.getByTestId('auto-coverage');
  await expect(coverage).toHaveText('Dmitrov–Pravdinsky, Moscow region');
  if(viewport.width>=760) expect(await coverage.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
  else {
   const tool=page.getByRole('combobox',{name:'Drawing tool',exact:true});
   await expect(tool).toHaveAccessibleDescription(/Dmitrov–Pravdinsky, Moscow region/);
   await expect(tool.locator('option[value="routing"]')).toContainText('Dmitrov–Pravdinsky, Moscow region');
   await page.getByTestId('top-bar-overflow-toggle').click();
   const description=page.getByTestId('routing-coverage');
   await expectReachable(description);
   await expect(description).toContainText('Dmitrov–Pravdinsky, Moscow region');
   await expectUnclipped(description);
  }
 });
}

async function expectEditorAnchorsVisible(page: Page) {
   await expect.poll(()=>page.evaluate(()=>{
    const positions=(window as unknown as {__editorAnchorPositions:()=>{x:number;y:number}[]}).__editorAnchorPositions();
    return positions.length>=2 && positions.every(({x,y})=>document.elementFromPoint(x,y)?.closest('.leaflet-container'));
   }),'Every fitted anchor must remain visible and clear of editor overlays').toBe(true);
}


for (const viewport of [{width:320,height:568},{width:844,height:390}]) {
 test(`editor Fit keeps route anchors clear of tools and follows profile layout at ${viewport.width}px`,async ({page},info) => {
  await page.setViewportSize(viewport);
  await installEditorAnchorProbe(page);
  await page.route('**/api/tracks/'+fixtureId+'**',route=>route.fulfill({json:{...fixtureTrack,is_owner:true,recorded_at:'2026-10-05T00:00:00Z',elevation_profile:[100,240,115]}}));
  await page.goto('/tracks/'+fixtureId+'/edit');
  const checkAnchors=()=>expectEditorAnchorsVisible(page);
  await checkAnchors();
  await page.getByTestId('route-points').click();
  await expectReachable(page.getByRole('button',{name:'Fit route',exact:true}));
  await page.getByRole('button',{name:'Fit route',exact:true}).click();
  await checkAnchors();
  await page.getByRole('button',{name:'Close panel',exact:true}).click();
  await page.getByTestId('editor-profile-toggle').click();
  await checkAnchors();
  const fit=await page.getByRole('button',{name:'Fit route',exact:true}).boundingBox();
  const tools=await page.getByTestId('editor-left-rail').boundingBox();
  expect(Math.max(0,Math.min(fit!.x+fit!.width,tools!.x+tools!.width)-Math.max(fit!.x,tools!.x))*Math.max(0,Math.min(fit!.y+fit!.height,tools!.y+tools!.height)-Math.max(fit!.y,tools!.y)),'Fit route must not overlap the drawing toolbar').toBe(0);
  await page.screenshot({path:info.outputPath('editor-fitted-profile.png'),animations:'disabled'});
 });
}

test('viewer reaches the final recorded height and matching position on a 10,000-vertex track',async ({page},info) => {
 const count = 10_000;
 const coordinates = Array.from({length:count}, (_,i)=>[37.8+i*0.00001,56+0.02*Math.sin(i/1100)]);
 const heights = coordinates.map((_,i)=>Math.round(155+50*Math.sin(i/800)));
 heights[count-1] = 274;
 let requests = 0;
 await page.route('**/api/tracks**',route=>{
  const url = new URL(route.request().url());
  if (!url.pathname.endsWith(fixtureId)) return route.fulfill({json:[]});
  requests++;
  return route.fulfill({json:{...fixtureTrack, length_km:17.65,is_owner:false,
   geom_geojson:{type:'MultiLineString',coordinates:[coordinates]}, elevation_profile:heights}});
 });
 await page.goto('/track/'+fixtureId);
 const surface = page.locator('.elevation-chart-container');
 await surface.press('End');
 await surface.press('Enter');
 const output = page.getByTestId('profile-position');
 await expect(output).toContainText('Point 10000.');
 await expect(output).toContainText('17.65 km');
 await expect(output).toContainText('274 m');
 await expect(page.locator('.marker-tooltip')).toContainText('274 m');
 expect(requests).toBe(1);
 await page.screenshot({path:info.outputPath('dense-profile.png'),animations:'disabled'});
});

test('editor segment feedback stays clear of drawing controls with Points open', async ({page}) => {
 await page.setViewportSize({width:1366,height:768});
 await page.goto('/tracks/new');
 await expect(page.getByTestId('route-points')).toBeVisible();
 await page.keyboard.press('l');
 await page.keyboard.press('n');
 const message = page.getByRole('status').filter({hasText:'New segment'});
 await expect(message).toBeInViewport({ratio:0.99});
 const box = (await message.boundingBox())!;
 const tools = (await page.getByRole('navigation',{name:'Editor tools'}).boundingBox())!;
 expect(box.y + box.height).toBeLessThanOrEqual(tools.y);
 await page.keyboard.press('ControlOrMeta+z');
 await expect(message).toBeHidden({timeout:1000});
});

test('editor tells the user exactly one more point is needed after the first click', async ({page}) => {
 await page.goto('/tracks/new');
 await expect(page.getByTestId('route-points')).toBeVisible();
 await page.keyboard.press('d');
 await page.locator('.leaflet-container').click({position:{x:420,y:250}});
 await expect(page.getByTestId('editor-profile')).toContainText('Add one more point');
 await page.keyboard.press('ControlOrMeta+s');
 await expect(page.getByTestId('save-requirements')).toHaveText('Add one more point to save');
 const hint = page.getByRole('status').filter({hasText:'Add one more point to save'});
 await expect(hint).toBeVisible();
 await hint.getByRole('button',{name:'Dismiss notification'}).click();
 await expect(hint).toBeHidden();
 await page.keyboard.press('ControlOrMeta+s');
 await expect(hint).toBeVisible();
 await page.locator('.leaflet-container').click({position:{x:650,y:320}});
 await expect(page.getByTestId('top-bar-save')).toBeEnabled();
 await expect(hint).toBeHidden({timeout:1000});
});

for (const width of [320,390,1366]) {
 test(`editor uses one road warning when the next point cannot be added at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:width === 390 ? 844 : 768});
  await page.goto('/tracks/new');
  const retry=page.getByTestId('top-bar-reload-graph');
  await expect(retry).toBeVisible();
  expect((await page.getByTestId('editor-map-region').boundingBox())!.height).toBeGreaterThan(100);
  const map=page.locator('.leaflet-container');
  await page.getByRole('button',{name:'Zoom in'}).click();
  await map.click({position:{x:120,y:200}});
  await expect(page.getByTestId('editor-profile')).toContainText('Add one more point');
  const draft=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trackly_draft')??'null'));
  await expect.poll(async()=>(await draft())?.editingState.viewport?.zoom).toBe(15);
  const before=await draft();
  await map.click({position:{x:240,y:310}});
  const straight=page.getByRole('button',{name:'Draw straight',exact:true});
  await expect(straight).toHaveCount(1);
  await expect(page.getByTestId('top-bar-status')).toContainText('Point not added');
  await expectReachable(retry);
  await straight.click();
  await expect(page.getByTestId('top-bar-status')).toBeHidden();
  await expect(page.getByTestId('route-unavailable')).toBeHidden();
  await expect.poll(async()=>(await draft())?.timestamp).not.toBe(before.timestamp);
  const after=(await draft()).editingState.viewport;
  expect(after.zoom).toBe(before.editingState.viewport.zoom);
  expect(after.lat).toBeCloseTo(before.editingState.viewport.lat,4);
  expect(after.lng).toBeCloseTo(before.editingState.viewport.lng,4);
  await map.click({position:{x:240,y:310}});
  await expect(page.getByTestId('top-bar-save')).toBeEnabled();
  await expect.poll(async()=>(await draft()).track.segments[0].points.length).toBe(2);
  const drawn=(await draft()).editingState.viewport;
  expect(drawn.zoom).toBe(after.zoom);
  expect(drawn.lat).toBeCloseTo(after.lat,4);
  expect(drawn.lng).toBeCloseTo(after.lng,4);
 });
}
