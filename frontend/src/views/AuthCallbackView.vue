<template>
  <div class="auth-callback-container">
    <div class="auth-callback-card ui-surface">
      <!-- Loading state -->
      <div
        v-if="isLoading"
        class="callback-loading" role="status"
      >
        <div class="spinner" aria-hidden="true" />
        <p>Completing sign in...</p>
      </div>

      <!-- Error state -->
      <div
        v-else-if="error"
        class="callback-error" :class="{ 'callback-cancelled': isCancelled }" :role="isCancelled ? 'status' : 'alert'"
      >
        <div class="error-icon">
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
            />
            <line
              x1="15"
              y1="9"
              x2="9"
              y2="15"
            />
            <line
              x1="9"
              y1="9"
              x2="15"
              y2="15"
            />
          </svg>
        </div>
        <h2>{{ isCancelled ? "Sign-in cancelled" : "Sign in failed" }}</h2>
        <p class="error-message text-balance">
          {{ error }}
        </p>
        <button
          class="btn-primary ui-primary"
          @click="goHome"
        >
          Back to map
        </button>
      </div>

      <!-- Success state (brief, before redirect) -->
      <div
        v-else
        class="callback-success" role="status"
      >
        <div class="success-icon">
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
            />
            <polyline points="9,12 12,15 16,10" />
          </svg>
        </div>
        <p>{{ statusMessage }}</p>
        <p class="redirect-message">
          {{ secondaryMessage }}
        </p>
      </div>
    </div>
  </div>
</template>

<!-- eslint-disable vue/block-lang -->
<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { clearOAuthState } from "../auth/oauth-client";
import { useRouter, useRoute } from "vue-router";
import { useAuth } from "../composables/useAuth";
import { useConfirm } from "../composables/useConfirm";

defineOptions({
  name: "AuthCallbackView",
});

const router = useRouter();
const route = useRoute();
const { handleCallback, migrateSessionTracks } = useAuth();
const { showConfirm } = useConfirm();

const isLoading = ref(true);
const isCancelled = computed(() => route.query.error === "access_denied");
const error = ref<string | null>(null);
const statusMessage = ref("Signed in successfully!");
const secondaryMessage = ref("Redirecting...");

let active = true;
let redirectTimer: ReturnType<typeof setTimeout> | undefined;

async function handleSessionMigration(pendingSessionId: string) {
  const confirmed = await showConfirm({
    title: "Link your tracks?",
    message:
      "Link tracks saved as a guest in this browser to your account so you can manage them from any device?",
    confirmText: "Link tracks",
    cancelText: "Skip",
  });

  if (!active) return;

  if (!confirmed) {
    statusMessage.value = "Track linking skipped.";
    return;
  }

  secondaryMessage.value = "Linking your tracks...";
  let result;
  while (active) {
    try {
      result = await migrateSessionTracks(pendingSessionId);
      break;
    } catch {
      if (!active) return;
      const retry = await showConfirm({
        title: "Could not link tracks",
        message: "You’re signed in. Check your connection and try linking your guest tracks again.",
        confirmText: "Retry",
        cancelText: "Skip",
      });
      if (!retry) {
        statusMessage.value = "Track linking skipped.";
        return;
      }
    }
  }
  const tracksMigrated = result?.tracks_migrated ?? 0;
  const poisMigrated = result?.pois_migrated ?? 0;

  if (tracksMigrated > 0 || poisMigrated > 0) {
    statusMessage.value = `Linked ${tracksMigrated} track${
      tracksMigrated === 1 ? "" : "s"
    } and ${poisMigrated} POI${poisMigrated === 1 ? "" : "s"}.`;
  } else {
    statusMessage.value = "No tracks were found to link.";
  }

  secondaryMessage.value = "Redirecting...";
}

const retryMessage = "Please return to the map and sign in again.";

function safeReturnPath(value: string | null): string {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  const target = router.resolve(value);
  return target.matched.length && !target.path.startsWith("/auth/") ? target.fullPath : "/";
}

async function processCallback() {
  const { code, state, error: providerError } = route.query;
  try {
    if (location.search || location.hash) {
      history.replaceState(history.state, "", location.pathname);
    }
    const savedState = sessionStorage.getItem("oauth_state");
    const ownsFlow = !!savedState && savedState === state;
    if (providerError !== undefined || typeof code !== "string" || !code || typeof state !== "string" || !state) {
      if (ownsFlow || !savedState) clearOAuthState();
      error.value = providerError === "access_denied"
        ? "Sign in was cancelled. You can return to the map and try again."
        : retryMessage;
      return;
    }

    const returnTo = safeReturnPath(sessionStorage.getItem("auth_return_to"));
    const pending = sessionStorage.getItem("pending_migration_session_id");
    if (ownsFlow) {
      sessionStorage.removeItem("auth_return_to");
      sessionStorage.removeItem("pending_migration_session_id");
    }
    const signedIn = await handleCallback(code, state);
    if (!active) return;
    if (!signedIn) {
      error.value = retryMessage;
      return;
    }
    isLoading.value = false;
    if (ownsFlow && pending) await handleSessionMigration(pending);
    if (active) redirectTimer = setTimeout(() => router.replace(returnTo), 1000);
  } catch {
    error.value = retryMessage;
  } finally {
    isLoading.value = false;
  }
}

onBeforeUnmount(() => {
  active = false;
  clearTimeout(redirectTimer);
});

function goHome() {
  router.replace("/");
}

onMounted(() => {
  processCallback();
});
</script>

<style scoped>
.auth-callback-container {
  min-height: 100dvh;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-canvas);
  padding: 20px;
}

.auth-callback-card {
  box-sizing: border-box;
  padding: 32px;
  max-width: 400px;
  overflow-wrap: anywhere;
  width: 100%;
  text-align: center;
}

.callback-loading,
.callback-error,
.callback-success {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.spinner {
  width: 48px;
  height: 48px;
  border: 4px solid var(--color-line);
  border-block-start-color: var(--color-action);
  border-radius: 50%;
}

@media (prefers-reduced-motion: no-preference) {
  .spinner {
    animation: spin 1s linear infinite;
  }
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.error-icon {
  color: var(--color-danger);
}

.callback-cancelled .error-icon {
  color: var(--color-muted);
}

.success-icon {
  color: var(--color-success);
}

h2 {
  margin: 0;
  font-size: 1.40625rem;
  color: var(--color-ink);
  font-weight: 600;
}

p {
  margin: 0;
  color: var(--color-muted);
  font-size: 1em;
  line-height: 1.5;
}

.error-message {
  max-width: 34ch;
  font-size: 0.9375rem;
}

.redirect-message {
  color: var(--color-muted);
  font-size: 0.9em;
}

.btn-primary  { margin-block-start: 8px; }





/* Mobile responsiveness */
@media (max-width: 500px) {
  .auth-callback-card {
    padding: 28px 24px;
  }
}
</style>
