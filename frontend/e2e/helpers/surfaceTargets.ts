import { expect, type Locator } from '@playwright/test';

export async function expectTarget(control: Locator) {
    // WebKit can round a fully visible fractional-width button to a 0.9997 intersection.
    await expect(control).toBeInViewport({ ratio: 0.999 });
    const target = await control.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return {
            size: Math.min(box.width, box.height),
            reachable: el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
        };
    });
    expect(target.reachable).toBe(true);
    expect(target.size).toBeGreaterThanOrEqual(44);
}

export async function revealTarget(control: Locator) {
    await expect(control).toBeVisible();
    await control.scrollIntoViewIfNeeded();
    await expectTarget(control);
}
