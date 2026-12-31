<template>
  <div id="app-container">
    <ErrorNotice v-if="buildUpdateAvailable" class="ui-surface fixed inset-x-3 bottom-3 z-[6000] mx-auto flex max-w-lg flex-wrap items-center gap-3 p-3 text-sm">
      <span>Part of Trackly couldn’t load. Check your connection and reload when you’re ready.</span>
      <template #actions>
        <button type="button" class="ui-primary" @click="reloadCurrentBuild">Reload Trackly</button>
      </template>
    </ErrorNotice>
    <template v-if="featureFlags.isLoaded">
      <ErrorNotice v-if="featureFlags.error" class="settings-warning ui-surface">
        <span>{{ featureFlags.error }}</span>
        <template #actions>
          <button type="button" class="ui-secondary shrink-0" :disabled="featureFlags.isLoading" @click="handleRetrySettings">{{ featureFlags.isLoading ? 'Retrying…' : 'Retry settings' }}</button>
        </template>
      </ErrorNotice>
      <router-view v-slot="{ Component, route }">
        <transition
          name="page"
          mode="out-in"
          appear
        >
          <keep-alive
            :include="['HomeView', 'TrackView']"
            :max="3"
          >
            <component
              v-if="!restoringTrack"
              :is="Component"
              :key="getComponentKey(route)"
            />
          </keep-alive>
        </transition>
      </router-view>

      <!-- Global dialog provider -->
      <ConfirmDialogProvider />
    </template>
    <div v-if="!featureFlags.isLoaded || restoringTrack" class="loading-screen bg-canvas" role="status" aria-label="Loading Trackly">
      <div class="app-loading-spinner"></div>
    </div>
  </div>
</template>

<script setup>
import ErrorNotice from "./components/ErrorNotice.vue";
import { buildUpdateAvailable, reloadCurrentBuild } from './utils/buildRecovery';
import { computed, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import ConfirmDialogProvider from "./components/ConfirmDialogProvider.vue";
import { useAuth } from "./composables/useAuth";
import { useFeatureFlagsStore } from "./stores/featureFlags";

const featureFlags = useFeatureFlagsStore();
const { initialize, isLoading, isInitialized } = useAuth();
const router = useRouter();
// Mount a deep-linked track once, with the restored viewer. Replacing Leaflet
// mid-initialization can detach its container while marker assets are loading.
const restoringTrack = computed(() => router.currentRoute.value.name === "Track"
  && featureFlags.isAuthEnabled && isLoading.value && !isInitialized.value);
const handleRetrySettings = () => featureFlags.fetchFlags();
onMounted(handleRetrySettings);

// A refresh also rotates the session cookie. Never race it against the code exchange.
watch([router.currentRoute, () => featureFlags.isAuthEnabled], ([route, enabled]) => {
  if (enabled && route.name && route.name !== "AuthCallback" && route.name !== "AuthGoogleCallback") {
    initialize();
  }
}, { immediate: true });

// Generate component key that ignores URL query params to prevent unnecessary rerenders
// This prevents map flicker when URL parameters like zoom, lat, lng change
function getComponentKey(route) {
  if (route.meta.keepAliveKey) {
    return route.meta.keepAliveKey;
  }

  // For HomeView, ignore query params to prevent rerender on map state changes
  if (route.name === "Home") {
    return "home-view";
  }

  // For TrackView, use path with ID but ignore query params
  if (route.name === "Track") {
    return `track-view-${route.params.id}`;
  }

  // Fallback to route path
  return route.path;
}
</script>

<style>
/* ============================================================
   Shared map-control tokens
   Map controls float over arbitrary tile imagery, so surfaces and
   focus rings must stay legible against light AND dark backgrounds.
   ============================================================ */
:root {
  /* Accent — one hue, three states. Replaces the four competing blues. */
  --accent: var(--color-action);
  --accent-hover: var(--color-action-hover);
  --accent-active: var(--color-active);

  --overlay-scrim: color-mix(in srgb, var(--color-ink) 40%, transparent);
  --control-bg: var(--color-surface);
  --control-bg-solid: var(--color-surface);
  --control-border: var(--color-line);
  --control-border-strong: var(--color-line);
  --control-icon: var(--color-ink);
  --control-icon-hover: var(--color-action);
  --control-shadow: 0 1px 3px #162b4814, 0 4px 14px #162b4814;
  --control-shadow-hover: var(--control-shadow);
  --control-radius: var(--radius-control);

  /* Focus ring. The control plane is white cards floating on map tiles, so a
     dark ring is the one colour that reads on both. box-shadow is not usable
     here: every control declares its own box-shadow in scoped styles and
     those declarations win over a global rule. */
  --focus-ring: var(--color-focus-ring);
  --focus-ring-offset: 2px;

  /* Type scale. Five steps on a 1.25 modular ratio (1.2 base, floored at
     13px because this is a map UI read at arm's length, not long-form).
     Before this the reachable surface carried thirteen sizes from 10px to
     18px, where adjacent steps differed by 1px and read as noise. */
  --text-xs: 0.8125rem; /* 13px — map badges, hints, metadata floor */
  --text-sm: 0.9375rem; /* 15px — labels, values, body */
  --text-md: 1.125rem; /* 18px — result titles, panel headings */
  --text-lg: 1.4063rem; /* 22px — track name in the tooltip */
  --text-xl: 1.75rem; /* 28px — reserved for the editor title only */

  /* Weight ladder. Nothing below 18px goes under 400, where the stroke
     disappears at map-control sizes. */
  --weight-normal: 400;
  --weight-medium: 500;
  --weight-bold: 600;

  /* Line height by role. Unitless so it scales with the size it sits on;
     microcopy runs tight, body runs open. */
  --leading-tight: 1.25; /* titles and single-line labels */
  --leading-snug: 1.4; /* two-line values */
  --leading-normal: 1.55; /* descriptions and empty-state copy */

  /* Semantic status. Toast borders already carried these three; they are
     named here so a component never re-invents a success or error hue. */
  --success: var(--color-success);
  --warning: var(--color-warning);
  --danger: var(--color-danger);
}

/* One focus treatment for the whole control plane. Custom controls ship
   :hover and :active styles but no ring of their own, so this is the only
   keyboard affordance they get. */
:where(button, a, input, select, textarea, [role="button"], [tabindex]):focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: var(--focus-ring-offset);
}

/* Interactive controls should act on the first tap, not wait out the
   double-tap-zoom delay. `manipulation` keeps pinch-to-zoom intact while
   removing the ~300ms tap lag on every control on the surface. */
:where(button, [role="button"], .collapse-btn, .collapse-button, .filter-button-compact) {
  touch-action: manipulation;
}

@media (forced-colors: active) {
  :where(button, a, input, select, textarea, [role="button"], [tabindex]):focus-visible {
    outline: 2px solid Highlight;
  }
}

/* Reduced motion is honored by authoring: every transition in the app is
   opt-in under `prefers-reduced-motion: no-preference`, so none of ours
   needs killing here. This net only neutralizes motion authored by
   third-party libraries we do not restyle (Leaflet pan/zoom/popups, VueForm
   multiselect and slider), which would otherwise keep moving. */
@media (prefers-reduced-motion: reduce) {
  .leaflet-container *,
  .leaflet-popup *,
  .multiselect,
  .multiselect *,
  .slider,
  .slider * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}

html,
body,
#app {
  height: 100%;
  margin: 0;
  padding: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto",
    "Helvetica Neue", Arial, sans-serif;
  /* One declaration, applied once. Every component inherits these rather than
     re-declaring smoothing locally. */
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  overflow: hidden;
}

#app {
  height: 100vh;
  height: 100dvh; /* dynamic viewport: nothing clipped behind mobile chrome */
  width: 100vw;
}

#app-container {
  height: 100%;
  width: 100%;
}

/* Reserve space for the notice, including map controls teleported to the body. */
:root:has(.settings-warning) {
  --settings-height: 4.5rem;
  --map-top: calc(var(--map-edge) + env(safe-area-inset-top, 0px) + var(--settings-height));
}
.settings-warning {
  position: fixed;
  inset-block-start: env(safe-area-inset-top, 0px);
  inset-inline: var(--map-left) var(--map-right);
  margin: 4px auto;
  z-index: 1250;
  box-sizing: border-box;
  max-width: 28rem;
  max-height: var(--settings-height);
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  font-size: var(--text-xs);
  line-height: var(--leading-snug);
  overflow-wrap: anywhere;
}
.settings-warning button { padding-inline: 8px; }

/* Page transition styles for smooth route changes */
@media (prefers-reduced-motion: no-preference) {
  .page-enter-active, .page-leave-active {
    transition: opacity 0.15s var(--ease-out, ease-out);
  }
}

.page-enter-from {
  opacity: 0;
}

.page-leave-to {
  opacity: 0;
}

.page-enter-to,
.page-leave-from {
  opacity: 1;
}

/* Ensure transitions don't interfere with map rendering */
.page-enter-active .leaflet-container,
.page-leave-active .leaflet-container {
  transition: none !important;
  /* Prevent flickering during transitions */
  will-change: auto;
}

/* Optimize map container performance */
.leaflet-container {
  /* Force hardware acceleration for better performance */
  transform: translateZ(0);
  /* Prevent subpixel rendering issues */
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

.loading-screen {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  height: 100dvh;
  width: 100vw;
}

.app-loading-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--color-line);
  border-top-color: var(--color-action);
  border-radius: 50%;
}

/* Spinners are the one animation that often survives reduced motion, but
   the preference asks for calm: reduced-motion users get a static ring. */
@media (prefers-reduced-motion: no-preference) {
  .app-loading-spinner {
    animation: spin 0.6s linear infinite;
  }
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
