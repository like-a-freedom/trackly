/** Match the API's UTF-8 limits while explaining the edit in characters. */
function lengthError(text: string, limit: number, label: string): string | null {
    const encoder = new TextEncoder();
    let excess = encoder.encode(text).length - limit;
    if (excess <= 0) return null;
    const characters = Array.from(text);
    let extra = 0;
    while (excess > 0) {
        excess -= encoder.encode(characters.pop()).length;
        extra++;
    }
    return `${label} is too long. Shorten it by ${extra} ${extra === 1 ? 'character' : 'characters'}.`;
}

export const validateTrackName = (name: string) => lengthError(name.trim(), 256, 'Track name');
export const validateTrackDescription = (description: string) => lengthError(description, 50_000, 'Description');
