<template>
  <div class="auth-button-container max-w-full">
    <!-- Authenticated: show user avatar button -->
    <div
      v-if="isAuthenticated"
      class="user-menu"
    >
      <button
        class="user-button map-tool"
        v-tooltip="user?.name || 'Account'" :aria-label="user?.name || 'Account'"
        @click="goToAccount"
      >
        <img
          v-if="user?.avatar_url"
          :src="user.avatar_url"
          :alt="user?.name || 'User'"
          class="user-avatar"
          referrerpolicy="no-referrer"
        >
        <div
          v-else
          class="avatar-placeholder-small"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path
              d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"
            />
          </svg>
        </div>
      </button>
    </div>

    <!-- Not authenticated: show login button -->
    <button
      v-else
      class="login-button map-tool"
      :class="showLabel ? 'max-w-full h-auto min-h-11 px-4 py-2' : 'px-2'"
      :disabled="isLoading && !chooseProvider"
      :aria-disabled="isLoading"
      :aria-busy="isLoading"
      v-tooltip="showLabel ? undefined : label"
      :aria-label="label"
      :aria-haspopup="chooseProvider ? 'dialog' : undefined"
      @click="chooseProvider ? chooser?.showModal() : handleLogin(flags.oidc?.issuer)"
    >
      <svg
        v-if="isLoading"
        class="spinner"
        width="20"
        height="20"
        viewBox="0 0 24 24"
      >
        <circle
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          stroke-width="3"
          fill="none"
          stroke-dasharray="40"
          stroke-dashoffset="10"
        />
      </svg>
      <LogIn v-else-if="flags.oidc" :size="20" aria-hidden="true" />
      <!-- Google G icon -->
      <svg
        v-else
        width="20"
        height="20"
        viewBox="0 0 24 24"
      >
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
      <span :class="showLabel ? 'min-w-0 [overflow-wrap:anywhere]' : 'whitespace-nowrap'">{{ showLabel ? label : 'Sign in' }}</span>
    </button>
    <dialog
      v-if="chooseProvider && !isAuthenticated"
      ref="chooser"
      aria-label="Sign in"
      class="provider-dialog ui-surface m-auto p-0 text-left backdrop:bg-black/25"
      @click.self="cancelLogin"
      @cancel="pending?.abort()"
      @close="failedProvider = ''"
    >
      <div class="grid min-w-0 gap-3 p-5">
        <div>
          <h2 class="m-0 text-lg font-semibold">Sign in</h2>
          <p class="mb-1 mt-1 text-sm leading-5 text-muted">
            Each provider has a separate account. Choose the one you used to save your tracks.
          </p>
        </div>
        <button class="ui-secondary" :aria-disabled="isLoading" @click="handleLogin()">
          Sign in with Google
        </button>
        <button class="ui-secondary min-w-0 [overflow-wrap:anywhere]" :aria-disabled="isLoading" @click="handleLogin(flags.oidc?.issuer)">
          Sign in with {{ flags.oidc?.name }}
        </button>
        <p v-if="isLoading" role="status" class="m-0 text-sm text-muted">Starting sign-in…</p>
        <ErrorNotice v-else-if="failedProvider">
          {{ failedProvider }} sign-in failed. Try again or choose another account.
        </ErrorNotice>
        <button class="ui-control text-muted" @click="cancelLogin">Cancel</button>
      </div>
    </dialog>
    <ErrorNotice
      v-if="failedProvider && !chooseProvider && !isAuthenticated"
      :class="showLabel ? 'mt-3' : 'ui-surface absolute bottom-full start-0 mb-2 w-max max-w-[min(20rem,calc(100dvw-2rem))] p-3'"
    >
      Could not start sign-in. Please try again.
    </ErrorNotice>
  </div>
</template>

<script setup lang="ts">
import ErrorNotice from "./ErrorNotice.vue";
import { computed, onBeforeUnmount, ref } from "vue";
import { LogIn } from "lucide-vue-next";
import { useFeatureFlagsStore } from "../stores/featureFlags";
import { useRouter } from "vue-router";
import { useAuth } from "../composables/useAuth";

defineProps<{ showLabel?: boolean }>();
const router = useRouter();
const { isAuthenticated, isLoading, user, login } = useAuth();

const flags = useFeatureFlagsStore();
const chooser = ref<HTMLDialogElement>();
const chooseProvider = computed(() => flags.google && !!flags.oidc);
const label = computed(() => chooseProvider.value ? "Sign in" : `Sign in with ${flags.oidc?.name ?? "Google"}`);
const failedProvider = ref("");
let pending: AbortController | undefined;
function cancelLogin() {
  pending?.abort();
  chooser.value?.close();
}
onBeforeUnmount(() => pending?.abort());

async function handleLogin(issuer?: string) {
  if (isLoading.value) return;
  failedProvider.value = "";
  pending = new AbortController();
  try {
    // Store current route for redirect after login
    sessionStorage.setItem(
      "auth_return_to",
      router.currentRoute.value.fullPath
    );
    await login(issuer, pending.signal);
  } catch {
    if (pending.signal.aborted) return;
    failedProvider.value = issuer ? flags.oidc?.name ?? "SSO" : "Google";
  } finally {
    pending = undefined;
  }
}

function goToAccount() {
  router.push("/account");
}
</script>

<style scoped>
.provider-dialog {
  box-sizing: border-box;
  width: min(22rem, 100vw - 2rem);
  max-height: calc(100dvh - 2rem);
}
.auth-button-container,
.user-menu { position: relative; }
.user-avatar,
.avatar-placeholder-small {
  width: 28px;
  height: 28px;
  border-radius: 50%;
}
.user-avatar { object-fit: cover; }
.avatar-placeholder-small {
  display: grid;
  place-items: center;
  background: var(--color-canvas);
  color: var(--color-muted);
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: no-preference) {
  .spinner { animation: spin 1s linear infinite; }
}
</style>
