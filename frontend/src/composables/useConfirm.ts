import { useConfirmStore, type ConfirmDialog, type ConfirmOptions } from '../stores/confirm';
import { storeToRefs } from 'pinia';
import type { Ref } from 'vue';

export function useConfirm() {
    const store = useConfirmStore();
    const { confirmDialogs } = storeToRefs(store);
    const showConfirm = store.showConfirm.bind(store);

    return {
        confirmDialogs: confirmDialogs as Ref<ConfirmDialog[]>,
        showConfirm: showConfirm as (options: ConfirmOptions) => Promise<boolean>,
        confirm: showConfirm as (options: ConfirmOptions) => Promise<boolean>, // alias for AccountView.vue:451,659,722
        confirmDialog: store.confirmDialog.bind(store),
    };
}
