// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import TrackFilterControl from '../TrackFilterControl.vue';
import { capitalize } from '../../utils/string';

// jsdom31 under Vitest 5 returns an empty computed `display` for inline
// styles, which breaks @vue/test-utils isVisible() for v-show elements.
// Walk ancestors checking the inline style instead (v-show semantics).
function isShown(element: Element): boolean {
    let node: HTMLElement | null = element as HTMLElement;
    while (node) {
        if (node.style?.display === 'none') return false;
        node = node.parentElement;
    }
    return true;
}


// Mock the Slider component
vi.mock('@vueform/slider', () => ({
    default: {
        name: 'Slider',
        props: ['modelValue', 'min', 'max', 'step', 'tooltip', 'lazy', 'format', 'range'],
        emits: ['update:modelValue'],
        template: `
      <div class="slider-mock">
        <input 
          type="range" 
          :min="min" 
          :max="max" 
          :step="step"
          :value="Array.isArray(modelValue) ? modelValue[0] : modelValue"
          @input="handleInput"
          data-testid="slider-min"
        />
        <input 
          v-if="range"
          type="range" 
          :min="min" 
          :max="max" 
          :step="step"
          :value="Array.isArray(modelValue) ? modelValue[1] : modelValue"
          @input="handleInputMax"
          data-testid="slider-max"
        />
      </div>
    `,
        methods: {
            handleInput(e) {
                const value = parseFloat(e.target.value);
                const newValue = this.range
                    ? [value, Array.isArray(this.modelValue) ? this.modelValue[1] : this.max]
                    : value;
                this.$emit('update:modelValue', newValue);
            },
            handleInputMax(e) {
                const value = parseFloat(e.target.value);
                const newValue = [
                    Array.isArray(this.modelValue) ? this.modelValue[0] : this.min,
                    value
                ];
                this.$emit('update:modelValue', newValue);
            }
        }
    }
}));

// Mock the CSS import
vi.mock('@vueform/slider/themes/default.css', () => ({}));

describe('TrackFilterControl', () => {
    let wrapper: VueWrapper<InstanceType<typeof TrackView>>;
    const LOCAL_STORAGE_KEY = 'trackFiltersVue';

    // Mock localStorage
    const mockLocalStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
    };

    // Filter state and disclosure state use different storage keys.
    const setStoredFilters = (value: string | null) => mockLocalStorage.getItem.mockImplementation(
        key => key === LOCAL_STORAGE_KEY ? value : null
    );

    // Helper function to create default props with all required properties
    const createDefaultProps = (overrides = {}) => ({
        categories: ['hiking', 'running'],
        minLength: 0,
        maxLength: 50,
        globalCategories: ['hiking', 'running', 'cycling', 'walking'],
        globalMinLength: 0,
        globalMaxLength: 50,
        minElevationGain: 0,
        maxElevationGain: 2000,
        globalMinElevationGain: 0,
        globalMaxElevationGain: 2000,
        minSlope: 0,
        maxSlope: 20,
        globalMinSlope: 0,
        globalMaxSlope: 20,
        hasElevationData: true,
        hasSlopeData: true,
        hasTracksInViewport: true,
        ...overrides
    });

    beforeEach(() => {
        wrapper = null;
        // Reset localStorage mock
        Object.defineProperty(window, 'localStorage', {
            value: mockLocalStorage,
            writable: true,
        });
        setStoredFilters(null);
        mockLocalStorage.setItem.mockClear();
        mockLocalStorage.removeItem.mockClear();

        // Mock console.error to suppress expected localStorage parsing errors
        vi.spyOn(console, 'error').mockImplementation(() => { });

        // Ensure matchMedia always defined for this suite (defensive)
        if (!window.matchMedia) {
            Object.defineProperty(window, 'matchMedia', {
                writable: true,
                value: vi.fn().mockImplementation(q => ({
                    matches: false,
                    media: q,
                    onchange: null,
                    addListener: vi.fn(),
                    removeListener: vi.fn(),
                    addEventListener: vi.fn(),
                    removeEventListener: vi.fn(),
                    dispatchEvent: vi.fn()
                }))
            });
        }
    });

    afterEach(() => {
        if (wrapper) {
            wrapper.unmount();
        }
        vi.restoreAllMocks();
    });


    it('activates only a slider changed by the user and resets all numeric restrictions', async () => {
        wrapper = mount(TrackFilterControl, {props:createDefaultProps()});
        await nextTick();
        const slider = wrapper.findComponent({name:'Slider'});
        slider.vm.$emit('update:modelValue', [10,20]);
        await nextTick();
        expect(wrapper.emitted('update:filter').at(-1)[0].rangeFiltersActive).toEqual({length:true,elevation:false,slope:false});
        expect(JSON.parse(mockLocalStorage.setItem.mock.calls.filter(([key]) => key === LOCAL_STORAGE_KEY).at(-1)[1]).rangeFiltersActive.length).toBe(true);
        wrapper.vm.resetFilters(); await nextTick();
        expect(wrapper.emitted('update:filter').at(-1)[0].rangeFiltersActive).toEqual({length:false,elevation:false,slope:false});
    });
    it('restores explicitly selected numeric restrictions', async () => {
        setStoredFilters(JSON.stringify({categories:[],lengthRange:[10,20],elevationGainRange:[0,2000],slopeRange:[0,20],rangeFiltersActive:{length:true,elevation:false,slope:false}}));
        wrapper = mount(TrackFilterControl, {props:createDefaultProps()});
        await nextTick();
        expect(wrapper.emitted('update:filter').at(-1)[0].rangeFiltersActive.length).toBe(true);
        expect(wrapper.emitted('update:filter').at(-1)[0].lengthRange).toEqual([10,20]);
    });
    describe('Initial state', () => {
        it('renders filter control correctly', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling']
                }),
            });

            expect(wrapper.find('.track-filter-control').exists()).toBe(true);
            expect(wrapper.find('.filter-section').exists()).toBe(true);
            expect(wrapper.find('.filter-actions').exists()).toBe(true);
        });

        it('displays all category checkboxes', async () => {
            const categories = ['hiking', 'running', 'cycling', 'walking'];
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories
                }),
            });

            await nextTick();

            const checkboxes = wrapper.findAll('.category-checkbox');
            expect(checkboxes.length).toBe(categories.length);

            categories.forEach((category, index) => {
                expect(checkboxes[index].attributes('value')).toBe(category);
                expect(wrapper.find(`label[for="category-${category}"]`).text()).toBe(capitalize(category));
            });
        });

        it('displays length range slider', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minLength: 5,
                    maxLength: 25
                }),
            });

            await nextTick();

            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            const sliderMax = wrapper.find('[data-testid="slider-max"]');

            expect(sliderMin.exists()).toBe(true);
            expect(sliderMax.exists()).toBe(true);
            // Slider uses stable values which are initialized from props
            expect(sliderMin.attributes('min')).toBe('0');
            expect(sliderMin.attributes('max')).toBe('25');
        });

        it('starts without a category filter even when global categories are already known', async () => {
            const globalCategories = ['hiking', 'running'];
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: globalCategories,
                    globalCategories
                }),
            });

            await nextTick();

            const checkboxes = wrapper.findAll('.category-checkbox');
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });
        });

        it('shows the full available length range before a threshold is set', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minLength: 5,
                    maxLength: 25,
                    globalMinLength: 10,
                    globalMaxLength: 30
                }),
            });

            await nextTick();

            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            const sliderMax = wrapper.find('[data-testid="slider-max"]');

            // Inactive filters span every value users can currently select.
            expect(sliderMin.element.value).toBe('0');
            expect(sliderMax.element.value).toBe('25');
        });

        it('shows no-tracks placeholder when hasTracksInViewport is false and no stable categories', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: false,
                    categories: [],
                    globalCategories: []
                }),
            });

            expect(wrapper.find('.no-tracks-placeholder').exists()).toBe(true);
            expect(wrapper.find('.filter-section').exists()).toBe(false);
            expect(wrapper.text()).toContain('No tracks here yet');
        });

        it.each([
            { myTracks: true },
            { categories: ['cycling'] },
            { lengthRange: [10, 20], rangeFiltersActive: { length: true } },
        ])('keeps a visible reset after restoring %o without matches', async (saved) => {
            setStoredFilters(JSON.stringify(saved));
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({ hasTracksInViewport: false, categories: [], globalCategories: [] }),
            });
            await nextTick();
            expect(wrapper.text()).toContain('No tracks match these filters');
            expect(wrapper.text()).not.toContain('No tracks here yet');
            await wrapper.get('.filter-actions button').trigger('click');
            expect(wrapper.text()).not.toContain('No tracks match these filters');
        });

        it('offers retry instead of import after a proxy failure', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({ hasTracksInViewport: false, categories: [], globalCategories: [], tracksError: 'HTTP 404' }),
            });
            expect(wrapper.text()).not.toContain('No tracks here yet');
            expect(wrapper.text()).toContain('HTTP 404');
            await wrapper.get('[data-testid="retry-tracks"]').trigger('click');
            expect(wrapper.emitted('retry-tracks')).toHaveLength(1);
        });

        it('shows filters when hasTracksInViewport is true', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true
                }),
            });

            expect(wrapper.find('.no-tracks-placeholder').exists()).toBe(false);
            expect(wrapper.find('.filter-section').exists()).toBe(true);
            // Should show category filters
            expect(wrapper.find('.category-checkboxes').exists()).toBe(true);
        });

        it('shows "My tracks" option and emits myTracks when toggled', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true
                }),
            });

            const myTracksCheckbox = wrapper.find('#show-my-tracks');
            expect(myTracksCheckbox.exists()).toBe(true);

            // Toggle the checkbox
            await myTracksCheckbox.setChecked(true);

            await nextTick();

            // Emitted update:filter should include myTracks = true
            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            const last = emitted![emitted.length - 1][0];
            expect(last).toHaveProperty('myTracks', true);
        });

        it('shows My tracks checkbox and hides other filters when no tracks match filter', async () => {
            // Start with tracks in viewport
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true,
                    categories: ['hiking', 'running'],
                }),
            });

            await nextTick();

            // Verify all filters are shown initially
            expect(wrapper.find('.filter-section').exists()).toBe(true);
            expect(wrapper.find('.category-checkboxes').exists()).toBe(true);
            const myTracksCheckbox = wrapper.find('#show-my-tracks');
            expect(myTracksCheckbox.exists()).toBe(true);

            // Toggle myTracks ON
            await myTracksCheckbox.setChecked(true);
            await nextTick();

            // Simulate no tracks matching the filter
            await wrapper.setProps({ hasTracksInViewport: false });
            await nextTick();

            // My tracks checkbox should still be visible
            expect(wrapper.find('#show-my-tracks').exists()).toBe(true);
            // Other filters should be hidden
            expect(wrapper.find('.category-checkboxes').exists()).toBe(true);
            // Should show special message for no matching tracks
            expect(wrapper.find('.no-tracks-placeholder').exists()).toBe(false);
            expect(wrapper.find('.filter-actions button').exists()).toBe(true);
            expect(wrapper.find('#show-my-tracks').exists()).toBe(true);
        });

        it('shows My tracks checkbox even when hasTracksInViewport is false but has stable categories', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: false,
                    categories: ['hiking', 'running'],
                    globalCategories: ['hiking', 'running', 'cycling'],
                }),
            });

            await nextTick();

            // My tracks checkbox should be visible
            const myTracksCheckbox = wrapper.find('#show-my-tracks');
            expect(myTracksCheckbox.exists()).toBe(true);

            // But other filters should be hidden since hasTracksInViewport is false
            expect(wrapper.find('.category-checkboxes').exists()).toBe(true);
            expect(wrapper.find('[data-testid="slider-min"]').exists()).toBe(true);
        });
    });

    describe('Category filtering', () => {
        it('handles category checkbox changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling']
                }),
            });

            await nextTick();

            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            await hikingCheckbox.setChecked(true);
            expect(hikingCheckbox.element.checked).toBe(true);
            await hikingCheckbox.setChecked(false);

            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(false);
        });

        it('updates available categories without requesting the same area again', async () => {
            wrapper = mount(TrackFilterControl, { props: createDefaultProps({ categories: [] }) });
            await nextTick();
            const updates = wrapper.emitted('update:filter')!.length;
            await wrapper.setProps({ categories: ['running'], maxElevationGain: 120 });
            expect(wrapper.find('input[value="running"]').exists()).toBe(true);
            expect(wrapper.emitted('update:filter')).toHaveLength(updates);
        });

        it('emits filter updates when categories change', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            const runningCheckbox = wrapper.find('input[value="running"]');
            await runningCheckbox.setChecked(true);

            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted!.at(-1)![0].categories).toEqual(['running']);
        });

        it('handles empty categories array', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: []
                }),
            });

            const checkboxes = wrapper.findAll('.category-checkbox');
            expect(checkboxes.length).toBe(0);
        });

        it('handles undefined categories', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: undefined
                }),
            });

            const checkboxes = wrapper.findAll('.category-checkbox');
            expect(checkboxes.length).toBe(0);
        });
    });

    describe('Length range filtering', () => {
        it('handles length range slider changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            await sliderMin.setValue('10');

            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted![emitted.length - 1][0].lengthRange).toEqual([10, 50]);
        });

        it('handles max range slider changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            const sliderMax = wrapper.find('[data-testid="slider-max"]');
            await sliderMax.setValue('30');

            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted![emitted.length - 1][0].lengthRange).toEqual([0, 30]);
        });

        it('updates when props change', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            await wrapper.setProps({
                minLength: 5,
                maxLength: 40,
            });

            await nextTick();

            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            const sliderMax = wrapper.find('[data-testid="slider-max"]');

            expect(sliderMin.attributes('min')).toBe('0');
            expect(sliderMax.attributes('max')).toBe('40');
        });
    });

    describe('Reset functionality', () => {
        it('resets filters to global default state', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'], // Current viewport
                    minLength: 5,
                    maxLength: 30,
                    globalCategories: ['hiking', 'running', 'cycling'], // Global session
                    globalMinLength: 0,
                    globalMaxLength: 50
                }),
            });

            await nextTick();

            // Change some filters
            const runningCheckbox = wrapper.find('input[value="running"]');
            await runningCheckbox.setChecked(true);

            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            await sliderMin.setValue('10');

            await nextTick();

            // Reset filters
            // Select the actual Reset button (avoid the first collapse button)
            const resetButton = wrapper.find('.filter-actions button');
            await resetButton.trigger('click');

            await nextTick();

            expect(wrapper.vm.selectedCategories).toEqual([]);
            expect(wrapper.vm.lengthRange).toEqual([0, 50]);
        });

        it('emits filter update on reset with global values', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'], // Current viewport
                    globalCategories: ['hiking', 'running', 'cycling'], // Global session
                    globalMinLength: 0,
                    globalMaxLength: 50
                }),
            });

            await nextTick();

            const resetButton = wrapper.find('.filter-actions button');
            await resetButton.trigger('click');

            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();

            const lastEmit = emitted![emitted.length - 1][0];
            expect(lastEmit.categories).toEqual([]);
            expect(lastEmit.lengthRange).toEqual([0, 50]); // Global range but clamped to viewport
        });

        it('handles reset when global props are missing', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'],
                    globalCategories: undefined,
                    globalMinLength: undefined,
                    globalMaxLength: undefined
                }),
            });

            await nextTick();

            const resetButton = wrapper.find('.filter-actions button');
            await resetButton.trigger('click');

            await nextTick();

            // Should fallback to empty array and default range
            expect(wrapper.vm.selectedCategories).toEqual([]);
            expect(wrapper.vm.lengthRange).toEqual([0, 50]);
        });
    });

    describe('LocalStorage persistence', () => {
        it('saves filters to localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'],
                    globalCategories: ['hiking', 'running'] // Match the viewport for this test
                }),
            });

            await nextTick();

            await wrapper.get('input[value="running"]').setChecked(true);
            await wrapper.get('input[value="hiking"]').setChecked(true);
            await wrapper.get('input[value="running"]').setChecked(false);

            await nextTick();

            expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
                LOCAL_STORAGE_KEY,
                JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                    categories: ['hiking'],
                    lengthRange: [0, 50],
                    elevationGainRange: [0, 2000],
                    slopeRange: [0, 20],
                    myTracks: false,
                    showHeatmap: false
                })
            );
        });

        it('saves empty categories to localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'],
                    globalCategories: ['hiking', 'running'] // Match the viewport for this test
                }),
            });

            await nextTick();

            // Deselect all categories
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            await hikingCheckbox.setChecked(false);
            await runningCheckbox.setChecked(false);

            await nextTick();

            // Should save empty categories array
            expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
                LOCAL_STORAGE_KEY,
                JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                    categories: [],
                    lengthRange: [0, 50],
                    elevationGainRange: [0, 2000],
                    slopeRange: [0, 20],
                    myTracks: false,
                    showHeatmap: false
                })
            );
        });

        it('restores filters from localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [5, 25],
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling']
                }),
            });

            await nextTick();

            // Check only hiking is selected
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(false);

            // Check length range is restored
            expect(wrapper.vm.lengthRange).toEqual([5, 25]);
        });

        it('restores empty categories from localStorage on page reload', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: [],
                lengthRange: [0, 50],
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling']
                }),
            });

            await nextTick();

            // Should respect saved empty selection, not auto-select all categories
            const checkboxes = wrapper.findAll('.category-checkbox');
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });

            // Length range should still be restored
            expect(wrapper.vm.lengthRange).toEqual([0, 50]);
        });

        it('handles invalid localStorage data', async () => {
            setStoredFilters('invalid json');

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            // Should fallback to global default state
            const checkboxes = wrapper.findAll('.category-checkbox');
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });

            expect(mockLocalStorage.removeItem).toHaveBeenCalledWith(LOCAL_STORAGE_KEY);
        });

        it('handles missing categories in localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['oldCategory', 'hiking'],
                lengthRange: [5, 25],
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            // Should only keep valid categories
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(false);
        });

        it('saves reset state to localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'],
                    globalCategories: ['hiking', 'running', 'cycling']
                }),
            });

            await nextTick();

            const resetButton = wrapper.find('.filter-actions button');
            await resetButton.trigger('click');

            await nextTick();

            expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
                LOCAL_STORAGE_KEY,
                JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                    categories: [],
                    lengthRange: [0, 50],
                    elevationGainRange: [0, 2000],
                    slopeRange: [0, 20],
                    myTracks: false,
                    showHeatmap: false
                })
            );
        });

        it('preserves only running selection after page refresh (user workflow)', async () => {
            // Simulate full user workflow:
            // 1. User starts with fresh app (no localStorage)
            // 2. User checks "running"
            // 3. User refreshes page (F5)
            // 4. Only "running" should remain selected

            // Step 1: Start with fresh app - no localStorage initially
            setStoredFilters(null);

            let wrapper1 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling'],
                    globalCategories: ['hiking', 'running', 'cycling'] // Match viewport for this test
                }),
            });

            await nextTick();

            // No categories are selected by default.
            let checkboxes = wrapper1.findAll('.category-checkbox');
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });

            const hikingCheckbox1 = wrapper1.find('input[value="hiking"]');
            const cyclingCheckbox1 = wrapper1.find('input[value="cycling"]');

            await wrapper1.get('input[value="running"]').setChecked(true);

            await nextTick();

            // Verify only "running" is selected
            const runningCheckbox1 = wrapper1.find('input[value="running"]');
            expect((hikingCheckbox1.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox1.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox1.element as HTMLInputElement).checked).toBe(false);

            // Step 3: Simulate page refresh by unmounting and creating new component
            // The localStorage should now contain ['running']
            const savedCalls = mockLocalStorage.setItem.mock.calls
                .filter(call => call[0] === 'trackFiltersVue')
                .map(call => ({ key: call[0], value: call[1] }));

            const savedState = savedCalls[savedCalls.length - 1]; // Get the last save

            expect(savedState).toBeTruthy();
            const parsedState = JSON.parse(savedState.value);
            expect(parsedState.categories).toEqual(['running']);

            wrapper1.unmount();

            // Now mock localStorage to return the saved state
            setStoredFilters(savedState.value);

            // Step 4: Create new component (simulating page refresh)
            const wrapper2 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling'],
                    globalCategories: ['hiking', 'running', 'cycling'] // Match viewport for this test
                }),
            });

            await nextTick();

            // Should restore only "running" selection
            const hikingCheckbox2 = wrapper2.find('input[value="hiking"]');
            const runningCheckbox2 = wrapper2.find('input[value="running"]');
            const cyclingCheckbox2 = wrapper2.find('input[value="cycling"]');

            expect((hikingCheckbox2.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox2.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox2.element as HTMLInputElement).checked).toBe(false);

            wrapper2.unmount();
        });

        it('preserves custom length range after page refresh', async () => {
            // Simulate user workflow:
            // 1. User starts with default range [0, 50]
            // 2. User adjusts range to [5, 25]
            // 3. User refreshes page (F5)
            // 4. Custom range [5, 25] should be restored

            // Step 1: Start with fresh app - no localStorage initially
            setStoredFilters(null);

            let wrapper1 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            // Step 2: User adjusts the length range
            // Simulate slider change by directly updating the component's reactive data
            wrapper1.vm.lengthRange = [5, 25];
            await nextTick();

            // Verify the change was applied
            expect(wrapper1.vm.lengthRange).toEqual([5, 25]);

            // Step 3: Simulate page refresh by unmounting and creating new component
            // The localStorage should now contain the custom range
            const savedCalls = mockLocalStorage.setItem.mock.calls
                .filter(call => call[0] === 'trackFiltersVue')
                .map(call => ({ key: call[0], value: call[1] }));

            const savedState = savedCalls[savedCalls.length - 1]; // Get the last save

            expect(savedState).toBeTruthy();
            const parsedState = JSON.parse(savedState.value);
            expect(parsedState.lengthRange).toEqual([5, 25]);

            wrapper1.unmount();

            // Now mock localStorage to return the saved state
            setStoredFilters(savedState.value);

            // Step 4: Create new component (simulating page refresh)
            const wrapper2 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            // Should restore custom length range
            expect(wrapper2.vm.lengthRange).toEqual([5, 25]);

            wrapper2.unmount();
        });

        it('preserves custom length range when track data changes after page refresh', async () => {
            // Simulate scenario where user has saved custom range,
            // but after page refresh, props.minLength/maxLength are initially different
            // and then updated to the final values

            // Mock localStorage with user's saved custom range
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [10, 30],
            }));

            // Step 1: Create component with initial props that don't match saved range
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running'],
                    minLength: 0,  // Different from saved range
                    maxLength: 100 // Different from saved range
                }),
            });

            await nextTick();

            // Should restore saved custom range (clamped to props if necessary)
            expect(wrapper.vm.lengthRange).toEqual([10, 30]);

            // Step 2: Simulate track data being loaded and props updating to final values
            await wrapper.setProps({
                categories: ['hiking', 'running'],
                minLength: 5,   // New final values
                maxLength: 40,
            });

            await nextTick();

            // Should preserve user's custom range but clamp to new bounds
            expect(wrapper.vm.lengthRange).toEqual([10, 30]); // Should stay within [5, 40]

            wrapper.unmount();
        });

        it('preserves custom length range through multiple prop updates simulating real app startup', async () => {
            // This test simulates the exact sequence that happens in real app:
            // 1. Component mounts with default min/max (often 0, 0)
            // 2. Track data loads and min/max get updated multiple times
            // 3. User's saved range should be preserved throughout

            // Mock localStorage with user's saved custom range
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [8, 25],
            }));

            // Step 1: App startup - component created with default/empty values
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: [],
                    minLength: 0,
                    maxLength: 0
                }),
            });

            await nextTick();

            // Should restore saved range even with 0,0 props
            expect(wrapper.vm.lengthRange).toEqual([8, 25]);

            // Step 2: First batch of tracks loaded
            await wrapper.setProps({
                categories: ['hiking'],
                minLength: 2,
                maxLength: 30,
            });

            await nextTick();

            // Should still preserve user's custom range
            expect(wrapper.vm.lengthRange).toEqual([8, 25]);

            // Step 3: More tracks loaded, range expands
            await wrapper.setProps({
                categories: ['hiking', 'running'],
                minLength: 1,
                maxLength: 50,
            });

            await nextTick();

            // Should still preserve user's custom range
            expect(wrapper.vm.lengthRange).toEqual([8, 25]);

            // Step 4: Final track data loaded
            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling'],
                minLength: 0.5,
                maxLength: 100,
            });

            await nextTick();

            // Should still preserve user's custom range
            expect(wrapper.vm.lengthRange).toEqual([8, 25]);

            wrapper.unmount();
        });
    });

    describe('Props reactivity', () => {
        it('updates categories when props change', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling', 'walking'],
            });

            await nextTick();

            const checkboxes = wrapper.findAll('.category-checkbox');
            expect(checkboxes.length).toBe(4);

            // Learning new categories must not activate a filter.
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });
        });

        it('preserves user selection when categories change', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [0, 50],
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling'],
            });

            await nextTick();

            // Should preserve saved selection
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            const cyclingCheckbox = wrapper.find('input[value="cycling"]');

            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(false);
            expect((cyclingCheckbox.element as HTMLInputElement).checked).toBe(false);
        });

        it('preserves empty selection when categories change', async () => {
            // User has explicitly deactivated all categories
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: [],
                lengthRange: [0, 50],
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            await nextTick();

            // Simulate new categories appearing (e.g., from map zoom/scroll)
            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling', 'walking'],
            });

            await nextTick();

            // Should NOT automatically select new categories - respect user's choice to have none selected
            const checkboxes = wrapper.findAll('.category-checkbox');
            checkboxes.forEach(checkbox => {
                expect((checkbox.element as HTMLInputElement).checked).toBe(false);
            });
        });

        it('clamps length range when props min/max change', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            // Set a custom range
            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            const sliderMax = wrapper.find('[data-testid="slider-max"]');
            await sliderMin.setValue('10');
            await sliderMax.setValue('40');

            await nextTick();

            // Change props to smaller range
            await wrapper.setProps({
                minLength: 15,
                maxLength: 35,
            });

            await nextTick();

            // Should preserve user selection, not clamp to new boundaries
            // The component preserves user preferences even when viewport changes
            const sliderMinAfter = wrapper.find('[data-testid="slider-min"]');
            const sliderMaxAfter = wrapper.find('[data-testid="slider-max"]');
            expect(sliderMinAfter.element.value).toBe('10'); // User's choice preserved
            expect(sliderMaxAfter.element.value).toBe('40'); // User's choice preserved
        });
    });

    describe('Edge cases', () => {
        it('handles empty localStorage response', async () => {
            setStoredFilters(null);

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            // Should use default values
            const checkbox = wrapper.find('.category-checkbox');
            expect((checkbox.element as HTMLInputElement).checked).toBe(false);
        });

        it('handles malformed length range in localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [100, 5], // Invalid: min > max
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking']
                }),
            });

            await nextTick();

            // Should fallback to global values when localStorage data is malformed
            const sliderMin = wrapper.find('[data-testid="slider-min"]');
            const sliderMax = wrapper.find('[data-testid="slider-max"]');
            expect(sliderMin.element.value).toBe('0');  // globalMinLength from createDefaultProps
            expect(sliderMax.element.value).toBe('50'); // globalMaxLength from createDefaultProps
        });

        it('emits initial filter state', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running']
                }),
            });

            // Wait for onMounted to complete
            await nextTick();
            await nextTick(); // Additional tick for watcher

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted![emitted.length - 1][0]).toEqual({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: [],
                lengthRange: [0, 50],
                elevationGainRange: [0, 2000],
                slopeRange: [0, 20],
                myTracks: false,
                showHeatmap: false
            });
        });

        it('preserves user selection when scrolling to areas without tracks', async () => {
            // Simulate user workflow:
            // 1. User has saved selection of ["running"] 
            // 2. User scrolls map to area without tracks (categories becomes empty)
            // 3. User selection should be preserved

            // Step 1: Mock localStorage with user's saved "running" selection
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['running'],
                lengthRange: [0, 50],
            }));

            // Create component with initial categories
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking', 'running', 'cycling']
                }),
            });

            await nextTick();

            // Verify user's selection is restored
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            const cyclingCheckbox = wrapper.find('input[value="cycling"]');

            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox.element as HTMLInputElement).checked).toBe(false);

            // Step 2: Simulate user scrolling to area without tracks
            // This causes allCategories to become empty array
            await wrapper.setProps({
                categories: [],  // No tracks in current viewport
                minLength: 0,
                maxLength: 50,
            });

            await nextTick();

            // Step 3: User selection should still be preserved
            // Checkboxes should retain their previous state even though categories prop is empty
            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox.element as HTMLInputElement).checked).toBe(false);

            // Step 4: Simulate user scrolling back to area with tracks
            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling'],
                minLength: 0,
                maxLength: 50,
            });

            await nextTick();

            // User selection should still be preserved
            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox.element as HTMLInputElement).checked).toBe(false);

            wrapper.unmount();
        });

        it('handles page refresh when allCategories is temporarily empty during app initialization', async () => {
            // Simulate real-world scenario:
            // 1. User has saved "running" selection
            // 2. User refreshes page (F5)
            // 3. During app startup, TrackMap may initially have empty polylines
            // 4. Component should still restore user's saved selection

            // Mock localStorage with user's saved "running" selection
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['running'],
                lengthRange: [0, 50],
            }));

            // Step 1: Simulate app startup where TrackMap initially has no polylines
            // This means allCategories computed property returns empty array initially
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: [] // allCategories is empty during app startup
                }),
            });

            await nextTick();

            // User's saved selection should be restored in internal state
            // even though there are no checkboxes to verify yet
            expect(wrapper.vm.selectedCategories).toEqual(['running']);

            // Step 2: Simulate TrackMap receiving polylines and computing categories
            await wrapper.setProps({
                categories: ['hiking', 'running', 'cycling'],
            });

            await nextTick();

            // Now checkboxes should reflect the saved selection
            const hikingCheckbox = wrapper.find('input[value="hiking"]');
            const runningCheckbox = wrapper.find('input[value="running"]');
            const cyclingCheckbox = wrapper.find('input[value="cycling"]');

            expect((hikingCheckbox.element as HTMLInputElement).checked).toBe(false);
            expect((runningCheckbox.element as HTMLInputElement).checked).toBe(true);
            expect((cyclingCheckbox.element as HTMLInputElement).checked).toBe(false);

            wrapper.unmount();
        });
    });

    describe('Elevation gain filtering', () => {
        it('displays elevation gain slider', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 100,
                    maxElevationGain: 1500
                }),
            });

            const elevationLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Elevation gain (m)')
            );
            expect(elevationLabel).toBeTruthy();
            expect(elevationLabel.element.textContent).toContain('Elevation gain (m)');

            // Since we're using the mock, check for slider inputs
            const sliders = wrapper.findAll('input[type="range"]');
            expect(sliders.length).toBeGreaterThanOrEqual(4); // 2 for length + 2 for elevation
        });

        it('sets elevation gain range to global default when no localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 50,
                    maxElevationGain: 1200,
                    globalMinElevationGain: 0,
                    globalMaxElevationGain: 2000
                }),
            });

            await nextTick();

            expect(wrapper.vm.elevationGainRange).toEqual([0, 2000]);
        });

        it('handles elevation gain slider changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();

            // Simulate elevation gain min slider change by directly updating reactive data
            wrapper.vm.elevationGainRange = [200, 2000];
            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted![emitted.length - 1][0].elevationGainRange).toEqual([200, 2000]);
        });

        it('handles elevation gain max slider changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();

            // Simulate elevation gain max slider change
            wrapper.vm.elevationGainRange = [0, 1500];
            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            expect(emitted![emitted.length - 1][0].elevationGainRange).toEqual([0, 1500]);
        });

        it('saves elevation gain range to localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    globalCategories: ['hiking'] // Match the viewport for this test
                }),
            });

            await nextTick();

            // Change elevation gain range
            wrapper.vm.elevationGainRange = [300, 1800];
            await nextTick();

            expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
                LOCAL_STORAGE_KEY,
                JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                    categories: [],
                    lengthRange: [0, 50],
                    elevationGainRange: [300, 1800],
                    slopeRange: [0, 20],
                    myTracks: false,
                    showHeatmap: false
                })
            );
        });

        it('restores elevation gain range from localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [5, 25],
                elevationGainRange: [150, 1200]
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();

            expect(wrapper.vm.elevationGainRange).toEqual([150, 1200]);
        });

        it('uses global elevation gain values on reset', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 100,
                    maxElevationGain: 1500,
                    globalMinElevationGain: 0,
                    globalMaxElevationGain: 2000
                }),
            });

            await nextTick();

            // Change elevation gain range
            wrapper.vm.elevationGainRange = [500, 1000];
            await nextTick();

            // Reset filters
            const resetButton = wrapper.find('.filter-actions button');
            await resetButton.trigger('click');
            await nextTick();

            // Should reset to global values, clamped to viewport bounds
            expect(wrapper.vm.elevationGainRange).toEqual([0, 2000]);
        });

        it('preserves elevation selection independently of result bounds', async () => {
            // Mock saved range that exceeds new viewport bounds
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [0, 50],
                elevationGainRange: [50, 2500] // Max exceeds new viewport
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000 // Lower than saved max
                }),
            });

            await nextTick();
            // Wait for watchers to process the clamping
            await nextTick();

            // Internal state preserves user's choice (for when they navigate back)
            expect(wrapper.vm.elevationGainRange).toEqual([50, 2500]);

            // But emitted values should be clamped to viewport bounds
            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            const lastEmit = emitted![emitted.length - 1][0];
            expect(lastEmit.elevationGainRange).toEqual([50, 2500]);
        });

        it('preserves elevation gain range when viewport props change', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();

            // Set custom elevation gain range
            wrapper.vm.elevationGainRange = [200, 1800];
            await nextTick();

            // Change viewport props
            await wrapper.setProps({
                minElevationGain: 50,
                maxElevationGain: 1500,
            });

            await nextTick();

            // Should preserve user selection, not reset to new viewport bounds
            expect(wrapper.vm.elevationGainRange).toEqual([200, 1800]);
        });

        it('handles missing elevation gain props gracefully', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: undefined,
                    maxElevationGain: undefined,
                    globalMinElevationGain: undefined,
                    globalMaxElevationGain: undefined
                }),
            });

            await nextTick();

            // Should use default values [0, 2000]
            expect(wrapper.vm.elevationGainRange).toEqual([0, 2000]);
        });

        it('preserves elevation gain range after page refresh workflow', async () => {
            // Step 1: Start with fresh app - no localStorage initially
            setStoredFilters(null);

            let wrapper1 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000,
                    globalCategories: ['hiking'] // Match viewport for this test
                }),
            });

            await nextTick();

            // Step 2: User adjusts elevation gain range
            wrapper1.vm.elevationGainRange = [400, 1600];
            await nextTick();

            // Step 3: Verify localStorage was updated
            const savedCalls = mockLocalStorage.setItem.mock.calls
                .filter(call => call[0] === 'trackFiltersVue')
                .map(call => ({ key: call[0], value: call[1] }));

            const savedState = savedCalls[savedCalls.length - 1];
            expect(savedState).toBeTruthy();
            const parsedState = JSON.parse(savedState.value);
            expect(parsedState.elevationGainRange).toEqual([400, 1600]);

            wrapper1.unmount();

            // Step 4: Mock page refresh with saved state
            setStoredFilters(savedState.value);

            const wrapper2 = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000,
                    globalCategories: ['hiking']
                }),
            });

            await nextTick();

            // Should restore custom elevation gain range
            expect(wrapper2.vm.elevationGainRange).toEqual([400, 1600]);

            wrapper2.unmount();
        });

        it('handles invalid elevation gain range in localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [0, 50],
                elevationGainRange: [2000, 100] // Invalid: min > max
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();

            // Should fallback to global values when localStorage data is malformed
            expect(wrapper.vm.elevationGainRange).toEqual([0, 2000]);
        });

        it('emits elevation gain range in filter updates', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minElevationGain: 0,
                    maxElevationGain: 2000
                }),
            });

            await nextTick();
            await nextTick(); // Wait for initial emit

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();

            const lastEmit = emitted![emitted.length - 1][0];
            expect(lastEmit).toHaveProperty('elevationGainRange');
            expect(Array.isArray(lastEmit.elevationGainRange)).toBe(true);
            expect(lastEmit.elevationGainRange.length).toBe(2);
        });

        it('preserves elevation gain range through viewport changes during app startup', async () => {
            // Mock localStorage with saved elevation gain range
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [0, 50],
                elevationGainRange: [300, 1200]
            }));

            // Step 1: App startup with default/empty elevation values
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: [],
                    minElevationGain: 0,
                    maxElevationGain: 0 // Empty during startup
                }),
            });

            await nextTick();

            // Should restore saved range even with 0,0 props
            expect(wrapper.vm.elevationGainRange).toEqual([300, 1200]);

            // Step 2: Track data loads and elevation bounds update
            await wrapper.setProps({
                categories: ['hiking'],
                minElevationGain: 50,
                maxElevationGain: 1800,
            });

            await nextTick();

            // Should preserve user's custom range
            expect(wrapper.vm.elevationGainRange).toEqual([300, 1200]);

            wrapper.unmount();
        });
    });

    describe('Filter Reset with Global Values Fix', () => {
        it('should use global values for reset instead of viewport values', async () => {
            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    // Viewport-based props (what user sees in current map area)
                    categories: ['running', 'cycling'],
                    minLength: 1.0,
                    maxLength: 5.0,
                    // Global session props (all available in session)
                    globalCategories: ['running', 'cycling', 'hiking', 'walking'],
                    globalMinLength: 0.5,
                    globalMaxLength: 10.0,
                    hasTracksInViewport: true
                }),
            });

            await nextTick();

            // Find and click reset button
            const resetButton = wrapper.find('.filter-actions button');
            expect(resetButton.text()).toBe('Reset');

            await resetButton.trigger('click');
            await nextTick();

            // Should emit filter update with global values, not viewport values
            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();

            const lastEmit = emitted![emitted.length - 1][0];

            expect(lastEmit.categories).toEqual([]);
            expect(lastEmit.lengthRange).toEqual([0.5, 10]); // Expect clamped to viewport, not global

            wrapper.unmount();
        });

        it('should preserve user selections when viewport props change', async () => {
            // Set up saved filter in localStorage
            const savedFilter = {
                categories: ['running'],
                lengthRange: [2.0, 8.0]
            };
            setStoredFilters(JSON.stringify(savedFilter));

            const wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['running', 'cycling'],
                    minLength: 1.0,
                    maxLength: 5.0,
                    globalCategories: ['running', 'cycling', 'hiking'],
                    globalMinLength: 0.5,
                    globalMaxLength: 10.0,
                    hasTracksInViewport: true
                }),
            });

            await nextTick();

            // Verify initial user selection is restored
            expect(wrapper.vm.selectedCategories).toEqual(['running']);
            expect(wrapper.vm.lengthRange).toEqual([2.0, 8.0]);

            // Simulate viewport change (zoom in to different area)
            await wrapper.setProps({
                categories: ['hiking'], // Different categories in new viewport
                minLength: 3.0, // Different range in new viewport
                maxLength: 4.0,
            });

            await nextTick();
            await nextTick(); // Additional tick for watchers to process prop change

            // User's saved selection should be preserved in component state
            expect(wrapper.vm.selectedCategories).toEqual(['running']); // Original user choice preserved
            expect(wrapper.vm.lengthRange).toEqual([2.0, 8.0]); // Original user choice preserved

            // But emitted values should be clamped/filtered to current viewport
            const emitted = wrapper.emitted('update:filter');
            const lastEmit = emitted![emitted.length - 1][0];

            // Categories should be filtered (running not available in new viewport)
            expect(lastEmit.categories).toEqual(['running']); // Preserve selection through empty results
            // Length range should be clamped to viewport bounds
            expect(lastEmit.lengthRange).toEqual([2.0, 8.0]); // Should match user selection, not forcibly clamped

            wrapper.unmount();
        });
    });

    describe('Slope filtering', () => {
        it('displays slope slider', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 15,
                    hasSlopeData: true
                }),
            });

            const slopeLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Slope (%)')
            );
            expect(slopeLabel).toBeTruthy();
            expect(slopeLabel.element.textContent).toContain('Slope (%)');

            // Since we're using the mock, check for slider inputs
            const sliders = wrapper.findAll('input[type="range"]');
            expect(sliders.length).toBeGreaterThanOrEqual(4); // 2 for length + 2 for slope
        });

        it('sets slope range to global default when no localStorage', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 15,
                    globalMinSlope: 0,
                    globalMaxSlope: 15,
                    hasSlopeData: true
                }),
            });

            await nextTick();

            expect(wrapper.vm.slopeRange).toEqual([0, 15]);
        });

        it('handles slope slider changes', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 20,
                    hasSlopeData: true
                }),
            });

            wrapper.vm.slopeRange = [2, 18];
            await nextTick();

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();
            const lastEmit = emitted![emitted.length - 1][0];
            expect(lastEmit.slopeRange).toEqual([2, 18]);
        });

        it('saves slope range to localStorage', async () => {
            const mockSetItem = vi.fn();
            Object.defineProperty(window, 'localStorage', {
                value: { ...mockLocalStorage, setItem: mockSetItem },
                writable: true
            });

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 20,
                    hasSlopeData: true
                }),
            });

            wrapper.vm.slopeRange = [3, 17];
            await nextTick();

            expect(mockSetItem).toHaveBeenCalledWith(
                'trackFiltersVue',
                expect.stringContaining('"slopeRange":[3,17]')
            );
        });

        it('restores slope range from localStorage', async () => {
            setStoredFilters(JSON.stringify({
        rangeFiltersActive: {length:false,elevation:false,slope:false},
                categories: ['hiking'],
                lengthRange: [0, 50],
                elevationGainRange: [0, 2000],
                slopeRange: [5, 15]
            }));

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 20,
                    hasSlopeData: true
                }),
            });

            await nextTick();

            expect(wrapper.vm.slopeRange).toEqual([5, 15]);
        });

        it('uses global slope values on reset', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 2,
                    maxSlope: 18,
                    globalMinSlope: 0,
                    globalMaxSlope: 20,
                    hasSlopeData: true,
                    hasTracksInViewport: true
                }),
            });

            await nextTick();

            // Open the filter panel first
            const compactButton = wrapper.find('.filter-button-compact');
            if (isShown(compactButton.element)) await compactButton.trigger('click');
            await nextTick();

            // Change slope range
            wrapper.vm.slopeRange = [5, 15];
            await nextTick();

            // Reset filters - find the Reset button specifically
            const resetButton = wrapper.findAll('button').find(btn =>
                btn.element.textContent.includes('Reset')
            );
            expect(resetButton).toBeTruthy();
            await resetButton.trigger('click');
            await nextTick();

            expect(wrapper.vm.slopeRange).toEqual([0, 20]);
        });

        it('emits slope range in filter updates', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    categories: ['hiking'],
                    minSlope: 0,
                    maxSlope: 20,
                    hasSlopeData: true
                }),
            });

            await nextTick();
            await nextTick(); // Wait for initial emit

            const emitted = wrapper.emitted('update:filter');
            expect(emitted).toBeTruthy();

            const lastEmit = emitted![emitted.length - 1][0];
            expect(lastEmit).toHaveProperty('slopeRange');
            expect(Array.isArray(lastEmit.slopeRange)).toBe(true);
            expect(lastEmit.slopeRange.length).toBe(2);
        });
    });

    it('keeps a usable slider alongside coincident observed bounds', async () => {
        wrapper = mount(TrackFilterControl, { props: createDefaultProps({
            minElevationGain: 933, maxElevationGain: 933,
            globalMinElevationGain: 933, globalMaxElevationGain: 933,
        }) });
        await nextTick();
        const section = wrapper.get('#filter-elevation-label').element.parentElement.parentElement;
        expect(section.querySelector('output').textContent).toBe('0 – 933 m');
        expect(section.querySelector('.slider-mock')).not.toBeNull();
    });

    it('keeps recovery controls and selections when a filter returns no tracks', async () => {
        wrapper = mount(TrackFilterControl, {props:createDefaultProps()});
        await nextTick();
        await wrapper.get('#category-hiking').setValue(true);
        await wrapper.setProps({hasTracksInViewport:false,categories:[]});
        await nextTick();
        expect(wrapper.find('#category-hiking').exists()).toBe(true);
        expect(wrapper.find('.filter-actions button').exists()).toBe(true);
        await wrapper.get('#show-my-tracks').setValue(true);
        await wrapper.get('#show-my-tracks').setValue(false);
        const updates = wrapper.emitted('update:filter');
        expect(updates.at(-1)[0].myTracks).toBe(false);
        expect(updates.at(-1)[0].categories).toContain('hiking');
    });

    it('retains numeric controls and slope selection after an empty response', async () => {
        wrapper = mount(TrackFilterControl, {props:createDefaultProps()});
        await nextTick();
        wrapper.findAllComponents({name:'Slider'}).at(-1).vm.$emit('update:modelValue', [3, 12]);
        await nextTick();
        await wrapper.setProps({categories:[],hasTracksInViewport:false,hasSlopeData:false,hasElevationData:false,minLength:0,maxLength:0,minSlope:0,maxSlope:0,minElevationGain:0,maxElevationGain:0});
        await new Promise(resolve => setTimeout(resolve, 400));
        expect(wrapper.findAllComponents({name:'Slider'})).toHaveLength(3);
        await wrapper.get('#show-my-tracks').setValue(true);
        expect(wrapper.emitted('update:filter').at(-1)[0].slopeRange).toEqual([3,12]);
    });

    it('excludes legacy custom categories from filter choices and restored selections', async () => {
        setStoredFilters(JSON.stringify({categories:['My own category','other']}));
        wrapper = mount(TrackFilterControl, {props:createDefaultProps({categories:['hiking','My own category','other']})});
        await nextTick();
        expect(wrapper.text()).not.toContain('My own category');
        expect(wrapper.find('#category-other').exists()).toBe(true);
        expect(wrapper.emitted('update:filter').at(-1)[0].categories).toEqual(['other']);
    });

    it('keeps usable sliders when all tracks have the same length and elevation', async () => {
        wrapper = mount(TrackFilterControl, {props:createDefaultProps({minLength:88.82,maxLength:88.82,minElevationGain:1947,maxElevationGain:1947})});
        await nextTick();
        const sliders = wrapper.findAllComponents({name:'Slider'});
        expect(sliders).toHaveLength(3);
        expect(sliders[0].props('min')).toBe(0);
        expect(sliders[0].props('max')).toBe(88.82);
        expect(sliders[1].props('min')).toBe(0);
        expect(sliders[1].props('max')).toBe(1947);
        sliders[0].vm.$emit('update:modelValue', [0,80]);
        await nextTick();
        expect(wrapper.emitted('update:filter').at(-1)[0].lengthRange).toEqual([0,80]);
    });

    describe('Optional Filter Visibility', () => {
        it('omits unavailable filter options but retains options after an empty response', async () => {
            wrapper = mount(TrackFilterControl, {props:createDefaultProps({hasElevationData:false,hasSlopeData:false})});
            await wrapper.get('.filter-options-btn').trigger('click');
            expect(wrapper.find('#show-elevation').exists()).toBe(false);
            expect(wrapper.find('#show-slope').exists()).toBe(false);
            expect(wrapper.text()).not.toContain('(no data)');
            await wrapper.setProps({hasElevationData:true,hasSlopeData:true});
            await wrapper.setProps({hasElevationData:false,hasSlopeData:false,hasTracksInViewport:false});
            expect(wrapper.get('#show-elevation').attributes('disabled')).toBeUndefined();
            expect(wrapper.get('#show-slope').attributes('disabled')).toBeUndefined();
        });

        it('shows elevation filter when hasElevationData is true', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasElevationData: true,
                    hasTracksInViewport: true
                }),
            });

            const elevationLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Elevation gain (m)')
            );
            expect(elevationLabel).toBeTruthy();
        });

        it('hides elevation filter when hasElevationData is false', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasElevationData: false,
                    hasTracksInViewport: true
                }),
            });

            const elevationLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Elevation gain (m)')
            );
            expect(elevationLabel).toBeFalsy();
        });

        it('shows slope filter when hasSlopeData is true', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasSlopeData: true,
                    hasTracksInViewport: true
                }),
            });

            const slopeLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Slope (%)')
            );
            expect(slopeLabel).toBeTruthy();
        });

        it('hides slope filter when hasSlopeData is false', () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasSlopeData: false,
                    hasTracksInViewport: true
                }),
            });

            const slopeLabel = wrapper.findAll('.filter-range-heading > span').find(label =>
                label.element.textContent.includes('Slope (%)')
            );
            expect(slopeLabel).toBeFalsy();
        });

        it('shows filter options button when panel is open', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true
                }),
            });

            // Open the panel by clicking the compact button
            const compactButton = wrapper.find('.filter-button-compact');
            if (isShown(compactButton.element)) await compactButton.trigger('click');

            const optionsButton = wrapper.find('.filter-options-btn');
            expect(optionsButton.exists()).toBe(true);
        });

        it('toggles filter options panel', async () => {
            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true
                }),
            });

            // Open the main panel
            const compactButton = wrapper.find('.filter-button-compact');
            if (isShown(compactButton.element)) await compactButton.trigger('click');

            const optionsButton = wrapper.find('.filter-options-btn');
            await optionsButton.trigger('click');

            const optionsPanel = wrapper.find('.filter-options-panel');
            expect(optionsPanel.exists()).toBe(true);
        });

        it('saves filter visibility preferences to localStorage', async () => {
            const mockLocalStorage = {
                getItem: vi.fn(() => null),
                setItem: vi.fn(),
                removeItem: vi.fn(),
                clear: vi.fn()
            };
            Object.defineProperty(window, 'localStorage', {
                value: mockLocalStorage,
                writable: true
            });

            wrapper = mount(TrackFilterControl, {
                props: createDefaultProps({
                    hasTracksInViewport: true
                }),
            });

            // Open panels
            const compactButton = wrapper.find('.filter-button-compact');
            if (isShown(compactButton.element)) await compactButton.trigger('click');
            const optionsButton = wrapper.find('.filter-options-btn');
            await optionsButton.trigger('click');

            // Toggle elevation filter visibility
            const elevationToggle = wrapper.find('#show-elevation');

            expect(elevationToggle.exists()).toBe(true);
            await elevationToggle.setChecked(false);
            await nextTick();

            expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
                'trackFilterOptions',
                expect.any(String)
            );
        });
    });
    it('toggles heatmap option and emits showHeatmap', async () => {
        wrapper = mount(TrackFilterControl, {
            props: createDefaultProps({
                hasTracksInViewport: true
            }),
        });

        const optionsButton = wrapper.find('.filter-options-btn');
        expect(optionsButton.exists()).toBe(true);
        await optionsButton.trigger('click');

        const heatmapCheckbox = wrapper.find('#show-heatmap');
        expect(heatmapCheckbox.exists()).toBe(true);
        await heatmapCheckbox.setValue(true);

        const emitted = wrapper.emitted('update:filter');
        expect(emitted).toBeTruthy();
        const latest = emitted![emitted.length - 1][0];
        expect(latest.showHeatmap).toBe(true);
    });
    it('retains the selected categories while the parent switches panels', async () => {
        wrapper = mount(TrackFilterControl, { props: createDefaultProps({ open: true }) });
        await nextTick();
        await wrapper.get('input[value="running"]').setValue(true);
        await wrapper.setProps({ open: false });
        expect(wrapper.find('[aria-label="Track filters"]').exists()).toBe(false);
        await wrapper.setProps({ open: true });
        expect(wrapper.get('input[value="hiking"]').element.checked).toBe(false);
        expect(wrapper.get('input[value="running"]').element.checked).toBe(true);
    });

});
