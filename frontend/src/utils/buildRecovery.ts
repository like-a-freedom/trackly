import { ref } from 'vue';

export const buildUpdateAvailable = ref(false);

export function isBuildLoadError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .+ failed/i.test(message);
}

export function handleBuildLoadError(error: unknown): void {
    if (isBuildLoadError(error)) buildUpdateAvailable.value = true;
}

export function reloadCurrentBuild(): void {
    // The editor flushes pending draft writes through its existing pagehide handler.
    window.dispatchEvent(new Event('pagehide'));
    window.location.reload();
}
