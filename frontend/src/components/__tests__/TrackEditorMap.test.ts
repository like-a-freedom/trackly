// @ts-nocheck - Test mocks don't need full type fidelity
import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';

vi.mock('@vue-leaflet/vue-leaflet', () => ({
    LMap: {
        name: 'LMap',
        template: '<div class="mock-lmap"><slot /></div>',
        emits: ['ready', 'click', 'mousedown', 'touchstart'],
    },
    LTileLayer: {
        name: 'LTileLayer',
        template: '<div class="mock-tile-layer"></div>',
    },
    LPolyline: {
        name: 'LPolyline',
        template: '<div class="mock-polyline"><slot /></div>',
        emits: ['click', 'contextmenu', 'mouseover', 'mouseout'],
    },
    LCircleMarker: {
        name: 'LCircleMarker',
        template: '<div class="mock-circle-marker"><slot /></div>',
        emits: ['click', 'mousedown', 'touchstart', 'contextmenu'],
    },
    LTooltip: {
        name: 'LTooltip',
        template: '<div class="mock-tooltip"><slot /></div>',
    },
}));

import TrackEditorMap from '../TrackEditorMap.vue';

describe('TrackEditorMap', () => {
    it('keeps the initial fit request until Leaflet is ready', () => {
        const wrapper=mount(TrackEditorMap,{props:{segments:[{points:[[50,30],[51,31]],waypoints:[0,1]}],totalPoints:2}});
        const map={getZoom:()=>14,on:vi.fn(),off:vi.fn(),fitBounds:vi.fn()};
        wrapper.vm.$.exposed.fitBounds();
        wrapper.vm.onMapReady(map);
        expect(map.fitBounds).toHaveBeenCalledOnce();
        wrapper.unmount();
    });
    it('preserves the camera when a routing warning resizes the map with one anchor', () => {
        let resize;
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback) { resize = callback; }
            observe() {}
            disconnect() {}
        });
        const wrapper = mount(TrackEditorMap, { props: {
            segments: [{ points: [[50, 30]], waypoints: [0] }], totalPoints: 1, editorMode: 'edit',
        } });
        const map = {
            getZoom: () => 14, getContainer: () => wrapper.find('.mock-lmap').element,
            getBounds: () => ({ contains: () => true }), on: vi.fn(), off: vi.fn(),
            fitBounds: vi.fn(), invalidateSize: vi.fn(),
        };
        try {
            wrapper.vm.onMapReady(map);
            wrapper.vm.onMapClick({ latlng: { lat: 51, lng: 31 } });
            resize();
            expect(map.invalidateSize).toHaveBeenCalledWith({ pan: true, animate: false });
            expect(map.fitBounds).not.toHaveBeenCalled();
        } finally { wrapper.unmount(); vi.unstubAllGlobals(); }
    });

    it('reveals a freshly drawn visible route only on layout resize and stops following after manual movement', () => {
        let resize;
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback) { resize=callback; }
            observe() {}
            disconnect() {}
        });
        const wrapper=mount(TrackEditorMap,{props:{segments:[{points:[[50,30],[51,31]],waypoints:[0,1]}],totalPoints:2,editorMode:'edit'}});
        const events=new Map();
        const contains=vi.fn(()=>true);
        const map={getZoom:()=>14,getContainer:()=>wrapper.find('.mock-lmap').element,getBounds:()=>({contains}),on:(name,handler)=>events.set(name,handler),off:vi.fn(),fitBounds:vi.fn(),invalidateSize:vi.fn(),
            getSize: () => ({ x: 390, y: 460 }), latLngToContainerPoint: () => ({ x: 15, y: 120 })};
        try {
            wrapper.vm.onMapReady(map);
            resize();
            expect(map.fitBounds).not.toHaveBeenCalled();
            wrapper.vm.onMapClick({latlng:{lat:52,lng:32}});
            expect(map.fitBounds).not.toHaveBeenCalled();
            expect(contains).not.toHaveBeenCalled();
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(1);
            expect(map.fitBounds.mock.lastCall[1].maxZoom).toBe(14);
            contains.mockReturnValue(false);
            wrapper.vm.onMapClick({latlng:{lat:52,lng:32}});
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(1);
            contains.mockReturnValue(true);
            wrapper.vm.onMapClick({latlng:{lat:52,lng:32}});
            events.get('dragstart')();
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(1);
            events.get('dragstart')();
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(1);
        } finally { wrapper.unmount(); vi.unstubAllGlobals(); }
    });
    it('fits outside overlays and follows layout resizing only until the user moves the camera', () => {
        let resize;
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback) { resize = callback; }
            observe() {}
            disconnect() {}
        });
        const wrapper = mount(TrackEditorMap,{props:{segments:[{points:[[50,30],[51,31]],waypoints:[0,1]}],totalPoints:2}});
        const root=wrapper.element;
        root.classList.add('track-editor-view');
        const container=wrapper.find('.mock-lmap').element;
        container.getBoundingClientRect=()=>({left:0,top:0,right:600,bottom:400,width:600,height:400});
        for(const [className,top,bottom] of [['editor-heading',0,60],['toolbelt',300,354]]) {
            const element=document.createElement('div'); element.className=className;
            element.getBoundingClientRect=()=>({left:0,top,right:600,bottom,width:600,height:bottom-top});
            root.append(element);
        }
        const events=new Map();
        const map={getZoom:()=>14,getContainer:()=>container,on:(event,handler)=>events.set(event,handler),off:vi.fn(),fitBounds:vi.fn(),panTo:vi.fn(),panInside:vi.fn(),invalidateSize:vi.fn()};
        try {
            wrapper.vm.onMapReady(map);
            wrapper.vm.$.exposed.panTo([50,30]);
            expect(map.panInside).toHaveBeenLastCalledWith([50,30],{paddingTopLeft:[40,72],paddingBottomRight:[40,112],animate:false});
            wrapper.vm.$.exposed.fitBounds();
            expect(map.fitBounds).toHaveBeenLastCalledWith([[50,30],[51,31]],{paddingTopLeft:[40,72],paddingBottomRight:[40,112],animate:false});
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(2);
            events.get('dragstart')();
            resize();
            expect(map.fitBounds).toHaveBeenCalledTimes(2);
        } finally { wrapper.unmount(); vi.unstubAllGlobals(); }
    });
    it('refreshes Leaflet paths after appending coordinates without shifting the camera', async () => {
        const segments = (await import('vue')).reactive([{ points: [], waypoints: [] }]);
        const wrapper = mount(TrackEditorMap,{props:{segments,totalPoints:0}});
        const center = wrapper.vm.mapCenter;
        const initial = wrapper.vm.segmentsWithColors[0].points;
        segments[0].points.push([56,37]);
        await wrapper.setProps({totalPoints:1});
        expect(wrapper.vm.mapCenter).toEqual(center);
        expect(initial).toHaveLength(0);
        expect(wrapper.vm.segmentsWithColors[0].points).toHaveLength(1);
    });
    it('clears the next-leg preview on click and on camera movement, including a queued pointer frame', async () => {
        const wrapper = mount(TrackEditorMap, {
            props: {segments: [{points:[[56,37]], waypoints:[0]}], editorMode:'edit', totalPoints:1},
        });
        const events = new Map<string, () => void>();
        wrapper.vm.onMapReady({
            getZoom: () => 14,
            on: (name, handler) => events.set(name,handler),
            off: vi.fn(),
        });
        const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const latlng = {lat:56.2,lng:37.5};
        wrapper.vm.handleSnapMove(latlng);
        await nextFrame();
        expect(wrapper.vm.nextLine).toEqual([[56,37],[56.2,37.5]]);
        wrapper.vm.onMapClick({latlng});
        expect(wrapper.vm.nextLine).toBeNull();
        wrapper.vm.handleSnapMove(latlng);
        events.get('movestart')?.();
        await nextFrame();
        expect(wrapper.vm.nextLine).toBeNull();
        wrapper.unmount();
    });
    it('uses the exact cursor coordinates when Shift bypasses automatic routing', () => {
        const wrapper = mount(TrackEditorMap,{props:{routingMode:'auto',snapToRoadMode:'on',snapToPoint:()=>({lat:55,lng:37})}});
        wrapper.vm.onMapClick({originalEvent:{shiftKey:true},latlng:{lat:56,lng:38}});
        expect(wrapper.emitted('addWaypoint')).toEqual([[56,38,true]]);
    });
    it('renders only the two anchors of a routed leg while retaining the whole line', () => {
        const points = Array.from({length:21},(_,i)=>[50,30+i/100]);
        const wrapper = mount(TrackEditorMap,{props:{segments:[{points, waypoints:[0,20]}],totalPoints:21}});
        expect(wrapper.findAll('[data-testid^="waypoint-"]')).toHaveLength(2);
        expect(wrapper.find('[data-testid="waypoint-0-20"]').exists()).toBe(true);
        expect(wrapper.vm.segmentsWithColors[0].points).toHaveLength(21);
    });
    it('keeps a stable map shell, context menu shell, and exposed map hooks', async () => {
        const wrapper = mount(TrackEditorMap, {
            props: {
                segments: [
                    {
                        points: [[50.45, 30.52], [50.46, 30.53], [50.47, 30.54]],
                        waypoints: [0, 2],
                        surfaceTypes: [],
                        color: '#1976D2',
                    },
                ],
                activeSegmentIndex: 0,
                totalPoints: 3,
                editorMode: 'edit',
            },
        });

        expect(wrapper.find('[data-testid="track-editor-map-wrapper"]').exists()).toBe(true);

        const mockMap = {
            getZoom: vi.fn(() => 14),
            on: vi.fn(),
            off: vi.fn(),
            fitBounds: vi.fn(),
            panInside: vi.fn(),
            zoomIn: vi.fn(),
            zoomOut: vi.fn(),
        };

        wrapper.vm.onMapReady(mockMap);
        wrapper.vm.$.exposed.fitBounds();
        wrapper.vm.$.exposed.panTo([50.45, 30.52]);
        wrapper.vm.$.exposed.zoomIn();
        wrapper.vm.$.exposed.zoomOut();

        expect(mockMap.fitBounds).toHaveBeenCalledWith([[50.45, 30.52], [50.47, 30.54]], { padding: [40, 40], animate:false });
        expect(mockMap.panInside).toHaveBeenCalledWith([50.45, 30.52], { padding:[40,40], animate: false });
        expect(mockMap.zoomIn).toHaveBeenCalledTimes(1);
        expect(mockMap.zoomOut).toHaveBeenCalledTimes(1);

        const event = {
            originalEvent: {
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
                clientX: 40,
                clientY: 60,
            },
        };

        wrapper.vm.onWaypointContextMenu(0, 0, event);
        await wrapper.vm.$nextTick();

        const contextMenu = wrapper.find('[data-testid="context-menu"]');
        expect(contextMenu.exists()).toBe(true);
        expect(contextMenu.attributes('role')).toBe('menu');
        expect(contextMenu.find('[data-testid="ctx-reverse"]').exists()).toBe(true);
    });
});
