import { describe, it, expect } from 'vitest';
import { isBuildLoadError } from '../buildRecovery';
describe('stale build detection', () => {
    it('recognizes browser chunk failures without treating API failures as an update', () => {
        expect(isBuildLoadError(new Error('Failed to fetch dynamically imported module: /assets/editor.js'))).toBe(true);
        expect(isBuildLoadError(new Error('Importing a module script failed.'))).toBe(true);
        expect(isBuildLoadError(new Error('Network error fetching tracks'))).toBe(false);
    });
});
