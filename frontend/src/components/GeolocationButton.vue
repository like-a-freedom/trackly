<template>
  <button
    type="button" class="geolocation-button map-tool"
    :disabled="gettingLocation"
    v-tooltip="
      gettingLocation ? 'Getting location...' : 'Center map on current location'
    " :aria-label="
      gettingLocation ? 'Getting location...' : 'Center map on current location'
    "
    @click="getCurrentLocation"
  >
    <svg
      v-if="!gettingLocation"
      class="geolocation-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    >
      <path
        d="m9.5 14.5-6.737-1.773c-.915-.241-1.015-1.5-.15-1.882l16.878-7.458c.71-.313 1.435.411 1.122 1.121l-7.458 16.879c-.383.865-1.641.765-1.882-.15L9.5 14.5z"
      />
    </svg>
    <svg
      v-else
      class="geolocation-icon spinning"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    >
      <path d="M12,4V2A10,10 0 0,0 2,12H4A8,8 0 0,1 12,4Z" />
    </svg>
  </button>
</template>

<script setup lang="ts">
import { ref } from "vue";

const emit = defineEmits<{
  "location-found": [payload: { latitude?: number; longitude?: number; error?: string }];
}>();

const gettingLocation = ref(false);

const getCurrentLocation = async () => {
  if (!navigator.geolocation) {
    emit("location-found", {
      error: "Geolocation is not supported by this browser",
    });
    return;
  }

  gettingLocation.value = true;

  try {
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000, // Cache for 1 minute
      });
    });

    const { latitude, longitude } = position.coords;
    emit("location-found", { latitude, longitude });
  } catch (err: unknown) {
    let errorMessage: string;
    const error = err as { code?: number; PERMISSION_DENIED?: number; POSITION_UNAVAILABLE?: number; TIMEOUT?: number };

    switch (error.code) {
      case error.PERMISSION_DENIED:
        errorMessage = "Location access is off for this site";
        break;
      case error.POSITION_UNAVAILABLE:
        errorMessage = "Location information is unavailable";
        break;
      case error.TIMEOUT:
        errorMessage = "Location request timed out";
        break;
      default:
        errorMessage = "An unknown error occurred while getting location";
        break;
    }

    emit("location-found", { error: errorMessage });
  } finally {
    gettingLocation.value = false;
  }
};
</script>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: spin 1s linear infinite; }
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
