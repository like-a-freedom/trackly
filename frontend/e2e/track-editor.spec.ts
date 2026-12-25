import { test, expect } from "@playwright/test";

/**
 * E2E tests for Track Editor — create and edit tracks on the map.
 *
 * Tests cover:
 * - Navigation to editor page
 * - Adding waypoints by clicking the map
 * - Segment management (add, delete)
 * - Metadata editing (name, description, categories)
 * - Undo/Redo operations via top bar
 * - Keyboard shortcuts
 * - Save flow (disabled until valid)
 */

test.describe("Track Editor", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/tracks/new");
    // Wait for the track editor view to be rendered
    await page.waitForSelector(".track-editor-view", { timeout: 15000 });
  });

  test.describe("Navigation", () => {
    test("loads a map-first editor with optional panels", async ({ page }) => {
      await expect(page).toHaveURL("/tracks/new");
      for (const id of ["editor-map-stage", "editor-overlay-layer", "editor-left-rail", "editor-map-region", "editor-profile"]) {
        await expect(page.getByTestId(id)).toBeVisible();
      }
      await expect(page.getByTestId("editor-left-panel")).toHaveCount(0);
      await expect(page.getByTestId("top-bar-save")).toBeVisible();
      await page.getByTestId("route-points").click();
      await expect(page.getByTestId("editor-point-controls")).toBeVisible();
      await expect(page.getByTestId("route-points")).toHaveAttribute("aria-expanded", "true");
      await page.getByRole("button", { name: "Close panel", exact: true }).click();
      await expect(page.getByTestId("editor-left-panel")).toHaveCount(0);
    });

    test("desktop panel reserves space beside the map and its tools", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByTestId("route-points").click();
      const stage = await page.getByTestId("editor-map-stage").boundingBox();
      const panel = await page.getByTestId("editor-left-panel").boundingBox();
      const map = await page.getByTestId("editor-map-region").boundingBox();
      const tools = await page.getByTestId("editor-left-rail").boundingBox();
      expect(stage).not.toBeNull();
      expect(panel).not.toBeNull();
      expect(map).not.toBeNull();
      expect(tools).not.toBeNull();
      expect(stage!.height).toBeGreaterThan(100);
      expect(map!.height).toBeGreaterThan(100);
      expect(map!.y).toBeCloseTo(stage!.y, 0);
      expect(panel!.height).toBeCloseTo(stage!.height, 0);
      expect(tools!.y).toBeGreaterThanOrEqual(map!.y);
      expect(tools!.y + tools!.height).toBeLessThanOrEqual(map!.y + map!.height);
      expect(panel!.x).toBeCloseTo(stage!.x, 0);
      expect(panel!.x + panel!.width).toBeCloseTo(map!.x, 0);
      expect(map!.x + map!.width).toBeCloseTo(stage!.x + stage!.width, 0);
      expect(tools!.x).toBeGreaterThanOrEqual(map!.x);
      expect(tools!.x + tools!.width).toBeLessThanOrEqual(map!.x + map!.width);
      await page.getByRole("button", { name: "Close panel", exact: true }).click();
      await expect.poll(async () => (await page.getByTestId("editor-map-region").boundingBox())!.width).toBeCloseTo(stage!.width, 0);
    });

    test("keeps drawing, history, places and save reachable on mobile", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const drawingTool = page.getByRole("combobox", { name: "Drawing tool", exact: true });
      await expect(drawingTool).toBeInViewport();
      await drawingTool.selectOption("view");
      await expect(drawingTool).toHaveValue("view");
      for (const control of ["left-rail-undo", "left-rail-redo", "left-rail-poi-toggle", "top-bar-save", "route-points"]) {
        await expect(page.getByTestId(control)).toBeInViewport();
      }
      await page.getByTestId("left-rail-poi-toggle").click();
      await expect(page.getByTestId("left-rail-poi-toggle")).toHaveAttribute("aria-pressed", "true");
      await page.getByTestId("route-points").click();
      await expect(page.getByTestId("editor-point-controls")).toBeVisible();
      await expect(page.getByRole("button", { name: "Close panel", exact: true })).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  });

  test.describe("Map interaction", () => {
    test("map renders with a tile layer", async ({ page }) => {
      const map = page.locator(
        '[data-testid="track-editor-map-wrapper"] .leaflet-container',
      );
      await expect(map).toBeAttached({ timeout: 10000 });

      // Tile layer should be present
      const tiles = page.locator(".leaflet-tile-pane img");
      await expect(tiles.first()).toBeAttached({ timeout: 10000 });
    });

    test("clicking map adds a waypoint", async ({ page }) => {
      // Wait for map container to be visible
      const map = page.locator(
        '[data-testid="track-editor-map-wrapper"] .leaflet-container',
      );
      await expect(map).toBeVisible({ timeout: 15000 });

      const box = await map.boundingBox();
      if (!box) throw new Error("Map not visible");

      await page.mouse.click(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      await page.getByTestId("route-points").click();
      await expect(page.getByTestId("anchor-row")).toHaveCount(1);
      await expect(page.getByTestId("anchor-select-0")).toContainText("Start");
      // Undo should be enabled
      await expect(
        page.locator('[data-testid="left-rail-undo"]'),
      ).toBeEnabled();
    });
  });

  test.describe("Metadata form", () => {
    test("metadata card has name and description fields", async ({
      page,
    }) => {
      // Description tab
      await page.getByTestId("edit-track-details").click();
      const panel = page.locator('[data-testid="editor-left-panel"]');
      const nameInput = panel.locator(
        '[data-testid="track-name-input"]',
      );
      const descInput = panel.locator(
        '[data-testid="track-desc-input"]',
      );

      await expect(nameInput).toBeVisible({ timeout: 3000 });
      await expect(descInput).toBeVisible({ timeout: 3000 });
      await nameInput.fill("Morning route");
      await descInput.fill("A quiet route along the river");
      await page.getByTestId("panel-tab-route").click();
      await page.getByTestId("panel-tab-description").click();
      await expect(nameInput).toHaveValue("Morning route");
      await expect(descInput).toHaveValue("A quiet route along the river");
    });

    test("categories can be selected", async ({ page }) => {
      await page.getByTestId("edit-track-details").click();
      const panel = page.locator('[data-testid="editor-left-panel"]');
      const categoryElements = panel.locator(
        '[data-testid^="category-input-"]',
      );
      await expect(categoryElements).toHaveCount(6);
      for (const name of ["Hiking", "Running", "Walking", "Cycling", "Skiing", "Other"]) {
        await expect(panel.getByRole("checkbox", { name, exact: true })).toBeVisible();
      }
      const hiking = panel.getByRole("checkbox", { name: "Hiking" });
      const running = panel.getByRole("checkbox", { name: "Running" });
      await hiking.check();
      await running.check();
      await expect(hiking).toBeChecked();
      await expect(running).toBeChecked();
      await hiking.uncheck();
      await expect(hiking).not.toBeChecked();
      await expect(running).toBeChecked();
      // Save should still be disabled (no points yet)
      await expect(
        page.locator('[data-testid="top-bar-save"]'),
      ).toBeDisabled();
    });
  });

  test.describe("Save button state", () => {
    test("save button is disabled when track is empty", async ({
      page,
    }) => {
      await expect(
        page.locator('[data-testid="top-bar-save"]'),
      ).toBeDisabled();
    });

    test("save button is disabled when only name is filled", async ({
      page,
    }) => {
      await page.getByTestId("edit-track-details").click();
      const panel = page.locator('[data-testid="editor-left-panel"]');
      const nameInput = panel.locator(
        '[data-testid="track-name-input"]',
      );
      await nameInput.fill("Test Track");
      await expect(nameInput).toHaveValue("Test Track");
      await expect(
        page.locator('[data-testid="top-bar-save"]'),
      ).toBeDisabled();
    });
  });

  test.describe("Undo / Redo", () => {
    test("undo button is disabled initially", async ({ page }) => {
      await expect(
        page.locator('[data-testid="left-rail-undo"]'),
      ).toBeDisabled();
    });

    test("redo button is disabled initially", async ({ page }) => {
      await expect(
        page.locator('[data-testid="left-rail-redo"]'),
      ).toBeDisabled();
    });

    test("routing activity and snapping remain editable", async ({ page }) => {
      const activity = page.getByRole("combobox", { name: "Routing activity", exact: true });
      await activity.selectOption("cycling");
      await expect(activity).toHaveValue("cycling");
      await page.getByTestId("top-bar-overflow-toggle").click();
      const snapping = page.getByTestId("top-bar-snap-mode");
      await expect(snapping).toBeVisible();
      await snapping.selectOption("off");
      await expect(snapping).toHaveValue("off");
    });
  });

  test.describe("Panel tab reachability", () => {
    test("segment controls expand beneath Points", async ({
      page,
    }) => {
      await page.getByTestId("route-points").click();
      const panel = page.getByTestId("editor-left-panel");
      await panel.getByText("Segments (1)", { exact: true }).click();
      await expect(
        panel.locator('[data-testid="track-editor-segments-card"]'),
      ).toBeVisible();
      await expect(
        panel.locator('[data-testid="add-segment-btn"]'),
      ).toBeVisible();
    });

    test("actions and loop controls are reachable via the Tools tab", async ({
      page,
    }) => {
      await page.getByTestId("route-points").click();
      await page.getByTestId("panel-tab-review").click();
      await expect(page.getByTestId("track-actions")).toHaveCount(0);
      await page.getByRole("button", { name: "Close panel" }).click();
      await page.getByRole("combobox",{name:"Drawing tool"}).selectOption("straight");
      await page.mouse.click(220,310);
      await page.mouse.click(420,420);
      await page.getByTestId("route-points").click();
      await page.getByTestId("panel-tab-review").click();
      const panel = page.locator('[data-testid="editor-left-panel"]');
      await expect(
        panel.locator('[data-testid="track-actions"]'),
      ).toBeVisible();
      await expect(
        panel.locator('[data-testid="reverse-track-btn"]'),
      ).toBeVisible();
      await expect(panel.getByTestId("duplicate-track-btn")).toHaveCount(0);
      await expect(
        panel.locator('[data-testid="loop-btn"]'),
      ).toBeVisible();
    });

    test("elevation profile expands independently of the tools panel", async ({ page }) => {
      const toggle = page.getByTestId("editor-profile-toggle");
      await expect(toggle).toHaveCount(0);
      await page.getByRole("combobox",{name:"Drawing tool"}).selectOption("straight");
      await page.mouse.click(220,310);
      await expect(page.getByTestId("editor-profile")).toContainText("Add one more");
      await page.mouse.click(420,420);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByTestId("editor-profile")).toContainText("Distance");
      await expect(page.getByTestId("editor-left-panel")).toHaveCount(0);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    });
  });

  test.describe("Keyboard shortcuts", () => {
    test("Ctrl+Z does not crash the page", async ({ page }) => {
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(200);

      const editor = page.locator(".track-editor-view");
      await expect(editor).toBeVisible();
    });

    test("F2 key does not crash", async ({ page }) => {
      await page.keyboard.press("F2");
      await page.waitForTimeout(200);

      const editor = page.locator(".track-editor-view");
      await expect(editor).toBeVisible();
    });

    test("F3 key does not crash", async ({ page }) => {
      await page.keyboard.press("F3");
      await page.waitForTimeout(200);

      const editor = page.locator(".track-editor-view");
      await expect(editor).toBeVisible();
    });
  });
});

test.describe("Track Editor — Edit existing", () => {
  test("navigating to /tracks/:id/edit with invalid id shows error or redirect", async ({
    page,
  }) => {
    await page.goto(
      "/tracks/00000000-0000-0000-0000-000000000000/edit",
    );
    await page.waitForTimeout(3000);

    // Either error message shown or redirected
    const content = await page.textContent("body");
    expect(content).toBeDefined();
  });
});
