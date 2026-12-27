// Test setup file for Vitest
import { config } from '@vue/test-utils';
import { tooltip } from './directives/tooltip';
config.global.directives.tooltip = tooltip;
import { vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// Install a global Pinia instance for all tests
setActivePinia(createPinia());

// Prevent Leaflet from trying to load any assets
vi.mock('leaflet/dist/leaflet.css', () => ({}));

// Mock static assets (PNG, SVG, etc.) to prevent import errors
vi.mock('*.png', () => ({ default: 'data:image/png;base64,mock' }));
vi.mock('*.svg', () => ({ default: 'data:image/svg+xml;base64,mock' }));
vi.mock('*.jpg', () => ({ default: 'data:image/jpeg;base64,mock' }));
vi.mock('*.jpeg', () => ({ default: 'data:image/jpeg;base64,mock' }));
vi.mock('*.gif', () => ({ default: 'data:image/gif;base64,mock' }));

// Mock specific Leaflet assets that cause issues
vi.mock('leaflet/dist/images/marker-icon.png', () => ({ default: 'data:image/png;base64,mock' }));
vi.mock('leaflet/dist/images/marker-icon-2x.png', () => ({ default: 'data:image/png;base64,mock' }));
vi.mock('leaflet/dist/images/marker-shadow.png', () => ({ default: 'data:image/png;base64,mock' }));
vi.mock('leaflet/dist/images/layers.png', () => ({ default: 'data:image/png;base64,mock' }));
vi.mock('leaflet/dist/images/layers-2x.png', () => ({ default: 'data:image/png;base64,mock' }));

// Mock Leaflet completely to prevent any asset imports
vi.mock('leaflet', () => {
    const mockMap = {
        setView: vi.fn(() => mockMap),
        on: vi.fn(() => mockMap),
        off: vi.fn(() => mockMap),
        remove: vi.fn(),
        getBounds: vi.fn(() => ({
            getNorthEast: vi.fn(() => ({ lat: 1, lng: 1 })),
            getSouthWest: vi.fn(() => ({ lat: 0, lng: 0 }))
        })),
        addLayer: vi.fn(() => mockMap),
        removeLayer: vi.fn(() => mockMap),
        fitBounds: vi.fn(() => mockMap),
        invalidateSize: vi.fn(() => mockMap),
        getContainer: vi.fn(() => document.createElement('div'))
    };

    const mockGeoJSON = {
        addTo: vi.fn(() => mockGeoJSON),
        on: vi.fn(() => mockGeoJSON),
        off: vi.fn(() => mockGeoJSON),
        remove: vi.fn(),
        setStyle: vi.fn(() => mockGeoJSON),
        eachLayer: vi.fn()
    };

    const mockTileLayer = {
        addTo: vi.fn(() => mockTileLayer),
        remove: vi.fn()
    };

    const mockMarkerClusterGroup = {
        addLayer: vi.fn(() => mockMarkerClusterGroup),
        removeLayer: vi.fn(() => mockMarkerClusterGroup),
        clearLayers: vi.fn(() => mockMarkerClusterGroup),
        addTo: vi.fn(() => mockMarkerClusterGroup),
        on: vi.fn(() => mockMarkerClusterGroup),
        off: vi.fn(() => mockMarkerClusterGroup),
        remove: vi.fn()
    };

    return {
        default: {
            map: vi.fn(() => mockMap),
            tileLayer: vi.fn(() => mockTileLayer),
            geoJSON: vi.fn(() => mockGeoJSON),
            Icon: {
                Default: {
                    mergeOptions: vi.fn(),
                    prototype: {
                        _getIconUrl: vi.fn(() => 'data:image/png;base64,mock'),
                        options: {
                            iconUrl: 'data:image/png;base64,mock',
                            iconRetinaUrl: 'data:image/png;base64,mock',
                            shadowUrl: 'data:image/png;base64,mock'
                        }
                    }
                }
            },
            MarkerClusterGroup: vi.fn(() => mockMarkerClusterGroup)
        }
    };
});

// Global test configuration
config.global.stubs = {
    // Stub out router-link if you're using Vue Router
    'router-link': true,
    'router-view': true,
    // Stub TrackMap component to prevent Leaflet mounting issues. The stub keeps
    // the real component's contract: same name (so `findComponent({ name })`
    // resolves it), same v-model events and the same props the view binds.
    'TrackMap': {
        name: 'TrackMap',
        template: '<div class="track-map-stub"></div>',
        props: ['polylines', 'zoom', 'center', 'bounds', 'markerLatLng', 'activeTrackId', 'url', 'attribution', 'heatmapPoints', 'showHeatmap', 'selectedTrackDetail', 'autoPanOnChartHover'],
        emits: ['update:center', 'update:zoom', 'update:bounds', 'trackClick', 'mapReady', 'trackMouseOver', 'trackMouseMove', 'trackMouseOut', 'open-search', 'filter-changed']
    }
};

// Mock leaflet.markercluster (v2 exposes a MarkerClusterGroup class)
vi.mock('leaflet.markercluster', () => ({
    MarkerClusterGroup: class {
        addLayer() { return this; }
        addLayers() { return this; }
        removeLayer() { return this; }
        clearLayers() { return this; }
        addTo() { return this; }
        on() { return this; }
        off() { return this; }
        remove() { return this; }
        getLayers() { return []; }
        getBounds() { return null; }
        getChildCount() { return 0; }
        getAllChildMarkers() { return []; }
    },
}));

// Mock leaflet.heat plugin (tests run in Node and don't need heat plugin behavior)
vi.mock('leaflet.heat', () => ({}));

// Create global L variable for plugins that expect it
(global as unknown as { L: unknown }).L = {
    map: vi.fn(() => ({
        setView: vi.fn(),
        on: vi.fn(),
        off: vi.fn(),
        remove: vi.fn(),
        getBounds: vi.fn(() => ({
            getNorthEast: vi.fn(() => ({ lat: 1, lng: 1 })),
            getSouthWest: vi.fn(() => ({ lat: 0, lng: 0 }))
        })),
        addLayer: vi.fn(),
        removeLayer: vi.fn(),
        fitBounds: vi.fn(),
        invalidateSize: vi.fn()
    })),
    tileLayer: vi.fn(() => ({
        addTo: vi.fn()
    })),
    geoJSON: vi.fn(() => ({
        addTo: vi.fn(),
        on: vi.fn(),
        off: vi.fn(),
        remove: vi.fn(),
        setStyle: vi.fn(),
        eachLayer: vi.fn()
    })),
    Icon: {
        Default: {
            mergeOptions: vi.fn()
        }
    },
    MarkerClusterGroup: vi.fn(() => ({
        addLayer: vi.fn(),
        removeLayer: vi.fn(),
        clearLayers: vi.fn(),
        addTo: vi.fn(),
        on: vi.fn(),
        off: vi.fn()
    }))
};

// Mock ResizeObserver for Leaflet
(global as unknown as { ResizeObserver: unknown }).ResizeObserver = class ResizeObserver {
    cb: (entries: Array<{ borderBoxSize: { inlineSize: number; blockSize: number } }>) => void;
    constructor(cb: (entries: Array<{ borderBoxSize: { inlineSize: number; blockSize: number } }>) => void) {
        this.cb = cb;
    }
    observe(): void {
        this.cb([{ borderBoxSize: { inlineSize: 0, blockSize: 0 } }]);
    }
    unobserve(): void { }
    disconnect(): void { }
};

// Mock vue-router composables (useRoute, useRouter) to avoid needing a real router in unit tests
const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockAfterEach = vi.fn();
const mockBeforeEach = vi.fn();

vi.mock('vue-router', () => {
    const route = {
        path: '/',
        fullPath: '/',
        name: 'home',
        params: { id: 'test-track-id' },
        query: {},
        hash: '',
        matched: [],
        meta: {}
    };
    return {
        onBeforeRouteLeave: vi.fn(),
        onBeforeRouteUpdate: vi.fn(),
        useRoute: () => route,
        useRouter: () => ({
            push: mockPush,
            replace: mockReplace,
            afterEach: mockAfterEach,
            beforeEach: mockBeforeEach,
            currentRoute: { value: route }
        }),
        // Export the mocks so they can be imported in tests
        __mocks: {
            push: mockPush,
            replace: mockReplace,
            afterEach: mockAfterEach,
            beforeEach: mockBeforeEach
        }
    };
});

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(), // deprecated
        removeListener: vi.fn(), // deprecated
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    })),
});

// Ensure document.body exists and has proper DOM methods
if (!document.body) {
    document.body = document.createElement('body');
}

// Add necessary DOM methods
document.body.appendChild = document.body.appendChild || vi.fn();
document.body.removeChild = document.body.removeChild || vi.fn();

// Mock createElement and ensure it returns objects with necessary methods
const originalCreateElement = document.createElement;
document.createElement = vi.fn((tagName: string) => {
    const element = originalCreateElement.call(document, tagName);
    if (tagName === 'a') {
        (element as HTMLAnchorElement).click = vi.fn();
        (element as HTMLAnchorElement).download = '';
        (element as HTMLAnchorElement).href = '';
        (element as HTMLElement).style = {} as unknown as string;
    }
    return element;
});

// Mock URL for blob creation
if (!(global as unknown as { URL: unknown }).URL) {
    (global as unknown as { URL: unknown }).URL = {};
}
(global as unknown as { URL: { createObjectURL: () => string; revokeObjectURL: () => void } }).URL.createObjectURL = vi.fn(() => 'mock-url');
(global as unknown as { URL: { createObjectURL: () => string; revokeObjectURL: () => void } }).URL.revokeObjectURL = vi.fn();

// Also ensure window.URL is properly mocked
if (!window.URL) {
    window.URL = {} as unknown as typeof window.URL;
}
window.URL.createObjectURL = vi.fn(() => 'mock-url');
window.URL.revokeObjectURL = vi.fn();

// Wrap URL constructor so that relative URLs are allowed in tests
if (typeof (global as unknown as { URL: unknown }).URL === 'function') {
    const NativeURL = global.URL;
    function URLWrapper(url: string, base?: string) {
        // If only a relative path (no base), default to http://localhost
        return new NativeURL(url, base || 'http://localhost');
    }
    URLWrapper.createObjectURL = NativeURL.createObjectURL;
    URLWrapper.revokeObjectURL = NativeURL.revokeObjectURL;
    URLWrapper.prototype = NativeURL.prototype;
    global.URL = URLWrapper as unknown as typeof global.URL;
    window.URL = URLWrapper as unknown as typeof window.URL;
}

// Mock fetch — always override Node/browser fetch with our test-friendly stub
// Simple fetch mock that handles common API paths used in tests
global.fetch = vi.fn(async (url: string | URL | Request, _opts?: RequestInit) => {
    const path = typeof url === 'string' ? url : ((url as Request)?.url || '');
    // Trim out origin so both absolute and relative URLs match
    const trimmed = (path || '').replace(/^https?:\/\/[^/]+/, '');
    // POIs endpoint
    if (trimmed.startsWith('/api/pois') || (trimmed.includes('/api/tracks/') && trimmed.includes('/pois'))) {
        return {
            ok: true,
            json: async () => []
        } as Response;
    }
    // Track details endpoint
    if (trimmed.includes('/api/tracks/') && !trimmed.includes('/pois')) {
        // Extract id and return simplified track object for tests
        const idMatch = trimmed.match(/\/tracks\/(.*?)(\/|$|\?)/);
        const id = idMatch ? idMatch[1] : 'test-track-id';
        return {
            ok: true,
            json: async () => ({
                id,
                latlngs: [[55.7558, 37.6173], [55.7568, 37.6173]],
                time_data: [null, '2024-01-01T10:00:00Z'],
                duration_seconds: 3600,
                recorded_at: '2024-01-01T09:00:00Z'
            })
        } as Response;
    }

    // Fallback
    return {
        ok: true,
        json: async () => ({})
    } as Response;
});

// Wrap the global Request constructor in tests so that relative URLs (e.g. '/api/tracks/1')
// don't throw when Request tries to create a URL object in Node's undici implementation.
// This mirrors browser behavior by using http://localhost as base for relative URLs.
if (typeof (global as unknown as { Request: unknown }).Request !== 'undefined') {
    const OriginalRequest = global.Request;
    global.Request = function (input: string | Request, init?: RequestInit) {
        try {
            if (typeof input === 'string' && input.startsWith('/')) {
                return new OriginalRequest(`http://localhost${input}`, init);
            }
            // If input is a Request-like object (undici passes Request), normalize its url
            if (input && (input as Request).url && typeof (input as Request).url === 'string' && (input as Request).url.startsWith('/')) {
                return new OriginalRequest(`http://localhost${(input as Request).url}`, init || input as RequestInit);
            }
        } catch (e: unknown) {
            // Fall back to original behavior if anything goes wrong
            console.warn('[test-setup] Request wrapper fallback:', e instanceof Error ? e.message : String(e));
        }
        return new OriginalRequest(input, init);
    } as unknown as typeof Request;
    // Preserve prototype chain so instanceof checks still work
    Object.setPrototypeOf(global.Request, OriginalRequest);
}

// Mock localStorage for tests
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        get length() { return Object.keys(store).length; },
        key(index: number) { return Object.keys(store)[index] ?? null; },
        getItem: (key: string) => (key in store ? store[key]! : null),
        setItem: (key: string, value: string) => { store[key] = String(value); },
        removeItem: (key: string) => { delete store[key]; },
        clear: () => { store = {}; },
        // For tests that check the raw store
        __getStore: () => store
    };
})();
// Always assign a reliable localStorage mock for tests (overwrite anything present)
// Use defineProperty because newer jsdom makes localStorage getter-only
Object.defineProperty(global, "localStorage", { value: localStorageMock, configurable: true, writable: true });
if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", { value: localStorageMock, configurable: true, writable: true });
}

// Async waits use `vi.waitUntil`, which polls for a truthy value. There is no global
// `waitFor` shim: vitest 4.1 `vi.waitFor` resolves as soon as its callback produces a
// non-thenable value, so it never actually waits (trap recorded in ADR 0018 and ADR 0033).

// Surface Vue warnings during tests, but fail the test when a component throws.
// Swallowing component errors here hides real regressions.
config.global.config.warnHandler = () => { };
config.global.config.errorHandler = (err: unknown) => {
    throw err;
};

// Suppress console warnings/errors and info/log to keep test output clean by default.
// You can disable suppression for a run by setting SUPPRESS_TEST_CONSOLE=false in the environment.
// Tests can still spy on console methods using `vi.spyOn(console, 'warn')` / `vi.spyOn(console, 'error')` / `vi.spyOn(console, 'log')`.
const __originalConsoleWarn = console.warn;
const __originalConsoleError = console.error;
const __originalConsoleLog = console.log;
const __originalConsoleInfo = console.info;
if (process.env.SUPPRESS_TEST_CONSOLE !== 'false') {
    console.warn = (..._args: unknown[]) => { /* suppressed during tests */ };
    console.error = (..._args: unknown[]) => { /* suppressed during tests */ };
    console.log = (..._args: unknown[]) => { /* suppressed during tests */ };
    console.info = (..._args: unknown[]) => { /* suppressed during tests */ };
}
// Keep originals available for debugging if needed
(global as unknown as { __originalConsoleWarn: typeof console.warn }).__originalConsoleWarn = __originalConsoleWarn;
(global as unknown as { __originalConsoleError: typeof console.error }).__originalConsoleError = __originalConsoleError;
(global as unknown as { __originalConsoleLog: typeof console.log }).__originalConsoleLog = __originalConsoleLog;
(global as unknown as { __originalConsoleInfo: typeof console.info }).__originalConsoleInfo = __originalConsoleInfo;
