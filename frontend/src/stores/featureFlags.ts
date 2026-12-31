import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { http } from '../http-instance';

export const useFeatureFlagsStore = defineStore('featureFlags', () => {
    const auth = ref<boolean>(false);
    const google = ref(true);
    const oidc = ref<{ name: string; issuer: string } | null>(null);
    const editor = ref<boolean>(false);
    const isLoaded = ref<boolean>(false);
    const error = ref<string | null>(null);
    const isLoading = ref(false);

    const isAuthEnabled = computed(() => auth.value);
    const isEditorEnabled = computed(() => editor.value);

    let pending: Promise<void> | null = null;
    function fetchFlags(): Promise<void> {
        if (isLoaded.value && !error.value) return Promise.resolve();
        if (pending) return pending;
        pending = loadFlags().finally(() => { pending = null; });
        return pending;
    }

    async function loadFlags(): Promise<void> {
        isLoading.value = true;
        let status: number | undefined;
        try {
            const res = await http('/api/feature-flags');
            status = res.status;
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (typeof data?.auth !== 'boolean' || typeof data?.editor !== 'boolean') throw new Error('Invalid feature flags');
            google.value = data.google ?? true;
            oidc.value = data.oidc ?? null;
            auth.value = data.auth;
            editor.value = data.editor;
            error.value = null;
        } catch (e) {
            console.warn('[FeatureFlags] /api/feature-flags failed', status, e instanceof Error ? e.name : 'Unknown');
            oidc.value = null;
            google.value = false;
            auth.value = false;
            editor.value = false;
            error.value = `Settings unavailable (/api/feature-flags${status ? ', HTTP ' + status : ''})`;
        } finally {
            isLoaded.value = true;
            isLoading.value = false;
        }
    }

    return {
        auth,
        google,
        oidc,
        editor,
        isLoaded,
        error,
        isLoading,
        isAuthEnabled,
        isEditorEnabled,
        fetchFlags
    };
});
