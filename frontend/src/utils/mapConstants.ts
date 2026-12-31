// Flyout panel padding for fitBounds
// Leaflet's paddingBottomRight expects [x, y] = [rightPadding, bottomPadding]
// Bottom padding accounts for the detail panel (max-height: 50vh, min-height: 200px)

// Function to calculate dynamic flyout padding based on viewport
// Returns options object for fitBounds with proper padding for detail panel
export function getDetailPanelFitBoundsOptions(): {
    paddingTopLeft: [number, number];
    paddingBottomRight: [number, number];
    animate: boolean;
    duration: number;
    maxZoom: number;
} {
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    // Reserve room for the full endpoint icon above the sheet, including landscape.
    const topPadding = 40;
    const sheetHeight = Math.max(200, Math.ceil(viewportHeight / 2));
    const bottomPadding = sheetHeight + 20;
    const sidePadding = viewportWidth < 640 ? 15 : 30;

    return {
        paddingTopLeft: [sidePadding, topPadding],       // [left, top]
        paddingBottomRight: [sidePadding, bottomPadding], // [right, bottom]
        animate: true,
        duration: 0.5,
        maxZoom: 16 // Limit zoom to keep more context visible
    };
}

// Polyline style constants
export const POLYLINE_WEIGHT_ACTIVE = 7;
export const POLYLINE_WEIGHT_SELECTED_DETAIL = 5;
export const POLYLINE_WEIGHT_DEFAULT = 4;

export const POLYLINE_OPACITY_ACTIVE = 1;
export const POLYLINE_OPACITY_HOVER_DIM = 0.75;
export const POLYLINE_OPACITY_SELECTED_DETAIL = 1;
export const POLYLINE_OPACITY_DEFAULT = 0.85;

/** The map and its initial road pack must use the same starting position. */
export function editorMapCenter(): [number, number] {
    try {
        const center = JSON.parse(localStorage.getItem('trackly_map_position') ?? 'null')?.center;
        if (Array.isArray(center) && center.length === 2 && center.every(Number.isFinite)) {
            return [center[0], center[1]];
        }
    } catch { /* Local storage may be unavailable. */ }
    return [56.04028, 37.83185];
}
