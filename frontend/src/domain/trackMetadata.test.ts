import { describe, expect, it } from 'vitest';
import { validateTrackName } from './trackMetadata';

describe('Track name byte limit', () => {
    it('accepts 256 bytes after trimming', () => {
        expect(validateTrackName('  ' + 'Я'.repeat(128) + '  ')).toBeNull();
    });

    it('counts the characters to remove, including a complete emoji', () => {
        expect(validateTrackName('Я'.repeat(127) + '🚵')).toBe('Track name is too long. Shorten it by 1 character.');
        expect(validateTrackName('Я'.repeat(128) + '🚵я')).toBe('Track name is too long. Shorten it by 2 characters.');
    });
});
