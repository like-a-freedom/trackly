<template>
  <!-- This component manages Leaflet polyline decorator programmatically -->
  <!-- No visible DOM elements needed - uses Leaflet's layer system -->
  <div
    class="track-direction-layer"
    style="display: none;"
  />
</template>

<!-- eslint-disable vue/block-lang -->
<script setup lang="ts">
import { shallowRef, watch, onMounted, onBeforeUnmount, inject, computed, unref, type MaybeRef } from 'vue';
import { getArrowRepeatInterval } from '../utils/trackGeometry';
import type { LatLngTuple } from '@/types';
import type { DecoratorSymbol } from 'leaflet';

interface Props {
  latlngs: LatLngTuple[];
  color?: string;
  zoom: number;
}

const props = withDefaults(defineProps<Props>(), {
  // Matches --accent. This default lives in JS, so it cannot use var().
  color: '#1976d2'
});

type InjectedMap = L.Map | { leafletObject?: L.Map; mapObject?: L.Map };
const leafletMap = inject<MaybeRef<InjectedMap | null>>('leafletMap', null);
const decorator = shallowRef<L.LayerGroup | L.Layer | null>(null);
let attachedMap: L.Map | null = null;
let generation = 0;

function getMapObject(): L.Map | null {
  const map = unref(leafletMap);
  if (!map) return null;
  if ('getZoom' in map) return map;
  return map.leafletObject || map.mapObject || null;
}

// Compute arrow interval based on zoom
const arrowInterval = computed(() => getArrowRepeatInterval(props.zoom));

// Check if we should show arrows
const shouldShow = computed(() => arrowInterval.value > 0 && props.latlngs.length >= 2);

// Create or update the decorator
async function updateDecorator() {
  // Clean up existing decorator
  removeDecorator();
  
  if (!shouldShow.value) {
    return;
  }

  const map = getMapObject();
  if (!map) return;
  const version = generation;

  try {
    // Dynamically import leaflet and polyline decorator
    const L = await import('leaflet');
    if (version !== generation) return;
    
    // Try to import polyline decorator, fallback gracefully if not available
    let PolylineDecorator;
    try {
      await import('leaflet-polylinedecorator');
      if (version !== generation) return;
      PolylineDecorator = L.default?.polylineDecorator || L.polylineDecorator;
    } catch {
      if (version !== generation) return;
      console.warn('[TrackDirectionLayer] leaflet-polylinedecorator not available, using fallback');
      // Use fallback arrow implementation
      attachedMap = map;
      createFallbackArrows(map, L.default || L);
      return;
    }

    if (!PolylineDecorator) {
      console.warn('[TrackDirectionLayer] PolylineDecorator not found');
      attachedMap = map;
      createFallbackArrows(map, L.default || L);
      return;
    }

    const LeafletLib = L.default || L;
    attachedMap = map;

    // Create decorator with directional chevrons
    // Small white arrow heads pointing in direction of movement
    decorator.value = PolylineDecorator(props.latlngs, {
      patterns: [
        {
          offset: 30,
          repeat: arrowInterval.value,
          symbol: LeafletLib.Symbol?.arrowHead({
            pixelSize: 8,
            headAngle: 50,
            polygon: false,
            pathOptions: {
              color: '#ffffff',
              weight: 2.5,
              opacity: 0.9,
              lineCap: 'round',
              lineJoin: 'round',
              className: 'track-direction-arrow',
              interactive: false
            }
          }) || createArrowSymbol(LeafletLib)
        }
      ]
    }).addTo(map);

  } catch (error) {
    console.error('[TrackDirectionLayer] Error creating decorator:', error);
  }
}

// Fallback arrow implementation using simple markers
function createFallbackArrows(map: L.Map, L: typeof import('leaflet')): void {
  if (!map || !props.latlngs || props.latlngs.length < 2) return;
  
  // Calculate chevron positions along the track
  const totalPoints = props.latlngs.length;
  const chevronCount = Math.min(Math.floor(totalPoints / 8), 80);
  
  if (chevronCount < 1) return;
  
  const step = Math.floor(totalPoints / chevronCount);
  const chevronGroup = L.layerGroup();
  
  for (let i = step; i < totalPoints - 1; i += step) {
    const current = props.latlngs[i];
    const next = props.latlngs[Math.min(i + 1, totalPoints - 1)];
    
    // Calculate bearing (direction of movement)
    const bearing = calculateBearing(current, next);
    
    // Create chevron marker
    const chevronIcon = L.divIcon({
      className: 'direction-chevron',
      html: createArrowSvg(bearing),
      iconSize: [10, 10],
      iconAnchor: [5, 5]
    });
    
    const marker = L.marker(current, { icon: chevronIcon, interactive: false });
    chevronGroup.addLayer(marker);
  }
  
  chevronGroup.addTo(map);
  decorator.value = chevronGroup;
}

// Calculate bearing between two points
function calculateBearing(start: LatLngTuple, end: LatLngTuple): number {
  const [lat1, lng1] = start;
  const [lat2, lng2] = end;
  
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δλ = (lng2 - lng1) * Math.PI / 180;
  
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  
  const θ = Math.atan2(y, x);
  return (θ * 180 / Math.PI + 360) % 360;
}

// Create chevron SVG - white chevron pointing in direction of movement
function createArrowSvg(rotation: number): string {
  // Chevron points right (>), then rotated by bearing
  // rotation is the bearing in degrees (0 = north, 90 = east)
  // SVG starts pointing UP, so we need to adjust
  const adjustedRotation = rotation + 90; // Make it point right first
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10" style="transform: rotate(${adjustedRotation}deg); transform-origin: center;">
    <polyline points="3,2 7,5 3,8" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

// Create arrow symbol for polyline decorator
function createArrowSymbol(L: typeof import('leaflet')): DecoratorSymbol {
  // Fallback if L.Symbol is not available
  return {
    buildSymbol: function(dirPoint) {
      return L.marker(dirPoint.latLng, {
        icon: L.divIcon({
          className: 'direction-chevron',
          html: createArrowSvg(dirPoint.heading),
          iconSize: [10, 10],
          iconAnchor: [5, 5]
        }),
        interactive: false
      });
    }
  };
}

// Remove decorator from map safely
function removeDecorator() {
  generation++;
  if (decorator.value) {
    try {
      if (attachedMap) decorator.value.removeFrom(attachedMap);
    } catch (e) {
      console.debug('[TrackDirectionLayer] Cleanup decorator:', e instanceof Error ? e.message : e);
    }
    decorator.value = null;
  }
  attachedMap = null;
}

// Watch for changes and update decorator
watch([() => props.latlngs, arrowInterval], updateDecorator);

// The injected ref becomes ready after the parent creates its native map.
watch(getMapObject, updateDecorator);
onMounted(updateDecorator);
onBeforeUnmount(removeDecorator);
</script>

<style>
/* Direction arrow styles */
.direction-arrow {
  z-index: 450 !important;
  pointer-events: none;
}

.direction-arrow svg {
  filter: drop-shadow(0 1px 1px oklch(0% 0 none / 0.2));
}
</style>
