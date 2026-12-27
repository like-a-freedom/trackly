import { ref, watch, type Ref } from 'vue';
import { events } from '../events';
import { http } from '../http-instance';

interface TrackItem {
  id: string;
  is_public: boolean;
  name?: string | null;
}

interface UseBulkOperationsOptions {
  tracks: Ref<TrackItem[]>;
  visibleTracks?: Ref<TrackItem[]>;
  selectedIds: Ref<string[]>;
  allVisibleSelected: Ref<boolean>;
  removeTracks: (ids: string[]) => void;
  confirm: (options: { title: string; message: string; items: string[]; confirmText: string }) => Promise<boolean>;
}

interface BulkOperationsState {
  bulkOperating: Ref<boolean>;
  error: Ref<string | null>;
  success: Ref<string | null>;
  toggleSelectAll: () => void;
  toggleSelection: (trackId: string) => void;
  bulkToggleVisibility: () => Promise<void>;
  bulkDelete: () => Promise<void>;
}

export function useBulkTrackOperations(options: UseBulkOperationsOptions): BulkOperationsState {
  const { tracks, selectedIds, allVisibleSelected, removeTracks, confirm } = options;

  const bulkOperating = ref(false);
  const error = ref<string | null>(null);
  const success = ref<string | null>(null);

  // Selection is scoped to the tracks the user can actually see: narrowing the
  // collection (search, deletions) must never leave bulk actions aiming at
  // hidden tracks.
  if (options.visibleTracks) {
    watch(options.visibleTracks, (visible) => {
      if (selectedIds.value.length === 0) return;
      const visibleIds = new Set(visible.map((track) => track.id));
      const retained = selectedIds.value.filter((id) => visibleIds.has(id));
      if (retained.length !== selectedIds.value.length) selectedIds.value = retained;
    });
  }

  function toggleSelectAll(): void {
    success.value = null;
    if (allVisibleSelected.value) {
      selectedIds.value = [];
    } else {
      selectedIds.value = (options.visibleTracks ?? tracks).value.map((t) => t.id);
    }
  }

  function toggleSelection(trackId: string): void {
    success.value = null;
    const index = selectedIds.value.indexOf(trackId);
    if (index === -1) {
      selectedIds.value = [...selectedIds.value, trackId];
    } else {
      selectedIds.value = selectedIds.value.filter((id) => id !== trackId);
    }
  }

  async function bulkToggleVisibility(): Promise<void> {
    if (selectedIds.value.length === 0 || bulkOperating.value) return;
    const operationIds = [...selectedIds.value];

    bulkOperating.value = true;
    error.value = null;
    success.value = null;
    try {
      const selected = new Set(operationIds);
      const selectedTracks = tracks.value.filter(track => selected.has(track.id));
      const becomingPublic = selectedTracks.filter(track => !track.is_public);
      const becomingPrivate = selectedTracks.filter(track => track.is_public);
      if (becomingPublic.length) {
        const confirmed = await confirm({
          title: 'Change track visibility?',
          message: `${becomingPublic.length} track${becomingPublic.length === 1 ? '' : 's'} will become public${becomingPrivate.length ? ` and ${becomingPrivate.length} track${becomingPrivate.length === 1 ? '' : 's'} will become private` : ''}. Public tracks are visible to anyone.`,
          items: [...becomingPublic.map(track => `${track.name || 'Unnamed Track'} → Public`), ...becomingPrivate.map(track => `${track.name || 'Unnamed Track'} → Private`)],
          confirmText: 'Change visibility',
        });
        if (!confirmed) return;
      }
      const response = await http('/api/account/tracks/bulk/visibility', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track_ids: operationIds }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (response.ok) {
        const data: { updated: TrackItem[] } = await response.json();
        const updated = new Map(data.updated.map(track => [track.id, track.is_public]));
        tracks.value.forEach(track => {
          if (updated.has(track.id)) track.is_public = updated.get(track.id)!;
        });
        selectedIds.value = selectedIds.value.filter(id => !updated.has(id));
        if (operationIds.some(id => !updated.has(id))) error.value = 'Some tracks could not be changed. Their selection is retained; please retry.';
        else success.value = `Visibility changed for ${operationIds.length} track${operationIds.length === 1 ? '' : 's'}.`;
      }
    } catch (cause) {
      error.value = 'Could not complete this action. Your selection is retained; please retry.';
      console.error('Failed to bulk toggle visibility:', cause);
    } finally {
      bulkOperating.value = false;
    }
  }

  async function bulkDelete(): Promise<void> {
    if (selectedIds.value.length === 0 || bulkOperating.value) return;
    const operationIds = [...selectedIds.value];

    bulkOperating.value = true;
    error.value = null;
    success.value = null;
    try {
      const selected = new Set(operationIds);
      const confirmed = await confirm({
        title: 'Delete Tracks',
        message: `Delete ${operationIds.length} selected track${operationIds.length === 1 ? '' : 's'}? This action cannot be undone.`,
        items: tracks.value.filter(track => selected.has(track.id)).map(track => track.name || 'Unnamed Track'),
        confirmText: 'Delete',
      });
      if (!confirmed) return;
      const response = await http('/api/account/tracks/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track_ids: operationIds }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (response.ok) {
        const data: { deleted: string[] } = await response.json();
        const deleted = new Set(data.deleted);
        removeTracks(data.deleted);
        for (const id of deleted) events.emit('track-deleted', { id });
        selectedIds.value = selectedIds.value.filter(id => !deleted.has(id));
        if (operationIds.some(id => !deleted.has(id))) error.value = 'Some tracks could not be deleted. Their selection is retained; please retry.';
        else success.value = `${operationIds.length} track${operationIds.length === 1 ? '' : 's'} deleted.`;
      }
    } catch (cause) {
      error.value = 'Could not complete this action. Your selection is retained; please retry.';
      console.error('Failed to bulk delete tracks:', cause);
    } finally {
      bulkOperating.value = false;
    }
  }

  return {
    bulkOperating,
    error,
    success,
    toggleSelectAll,
    toggleSelection,
    bulkToggleVisibility,
    bulkDelete,
  };
}
