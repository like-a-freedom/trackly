import { describe, expect, it } from 'vitest';
import { covers, roadAreas, splitArea } from '../roadWindows';

describe('browser road extracts', () => {
    it('rounds outwards across zero without sending anchor coordinates', () => {
        expect(
            roadAreas([
                [-0.001, -0.003],
                [0.002, 0.001],
            ]),
        ).toEqual([[-0.01, -0.01, 0.01, 0.01]]);
        expect(
            roadAreas([
                [50.001, 30.001],
                [50.002, 30.002],
            ]),
        ).toEqual(
            roadAreas([
                [50.002, 30.002],
                [50.003, 30.0021],
            ]),
        );
    });
    it('covers a long diagonal with overlapping areas instead of its enclosing rectangle', () => {
        const areas = roadAreas([
            [50, 30],
            [55, 37],
        ]);
        expect(areas.length).toBeGreaterThan(1);
        expect(areas.length).toBeLessThan(100);
        for (let i = 0; i <= 1000; i++) {
            expect(areas.some((area) => covers(area, [[50 + i * 0.005, 30 + i * 0.007]]))).toBe(true);
        }
        expect(areas.some((area) => covers(area, [[50, 37]]))).toBe(false);
        for (const [s, w, n, e] of areas) expect((n - s) * (e - w)).toBeLessThan(0.025);
    });
    it('deduplicates nearby stops, follows bends and rejects invalid points', () => {
        expect(
            roadAreas([
                [50, 30],
                [50.003, 30.0021],
                [50.006, 30.006],
            ]),
        ).toHaveLength(1);
        expect(
            roadAreas([
                [50, 30],
                [51, 30],
                [51, 31],
            ]).some((a) => covers(a, [[51, 30]])),
        ).toBe(true);
        expect(roadAreas([[NaN, 30]])).toEqual([]);
        expect(roadAreas([])).toEqual([]);
    });
    it('splits dense extracts without losing either side or recursing forever', () => {
        expect(splitArea([0, 0, 1, 2])).toEqual([
            [0, 0, 1, 1],
            [0, 1, 1, 2],
        ]);
        expect(splitArea([0, 0, 0.005, 0.005])).toBeNull();
    });
});

it('crosses the date line without fetching the other 359 degrees', () => {
    const areas = roadAreas([
        [51, 179.91],
        [51.01, -179.96],
    ]);
    expect(areas.length).toBeLessThan(5);
    expect(areas.some((area) => covers(area, [[51, 179.91]]))).toBe(true);
    expect(areas.some((area) => covers(area, [[51.01, -179.96]]))).toBe(true);
    expect(areas.every(([s, w, n, e]) => w >= -180 && e <= 180 && e - w < 0.2 && n > s)).toBe(true);
});

it('keeps at least 500 metres around high-latitude anchors', () => {
    const [area] = roadAreas([
        [70, 20],
        [70.01, 20.01],
    ]);
    expect(
        covers(area, [
            [70, 19.987],
            [70.01, 20.023],
        ]),
    ).toBe(true);
});

it('does not request the entire surrounding city for a short leg', () => {
    expect(
        roadAreas([
            [43.24, 76.94],
            [43.245, 76.945],
        ]),
    ).toEqual([[43.235, 76.93, 43.25, 76.955]]);
});
