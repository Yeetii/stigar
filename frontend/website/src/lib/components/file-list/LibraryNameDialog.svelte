<script lang="ts">
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import * as Dialog from '#lib/components/ui/dialog/index.js';

    let {
        open = $bindable(false),
        title,
        label = 'Name',
        saveLabel = 'Save',
        value = '',
        onSave,
    }: {
        open: boolean;
        title: string;
        label?: string;
        saveLabel?: string;
        value?: string;
        onSave: (name: string) => void;
    } = $props();

    let draft = $state('');

    $effect(() => {
        if (open) {
            draft = value;
        }
    });

    function save() {
        const name = draft.trim();
        if (!name) {
            return;
        }
        onSave(name);
        open = false;
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Trigger class="hidden" />
    <Dialog.Content class="sm:max-w-md">
        <Dialog.Header>
            <Dialog.Title>{title}</Dialog.Title>
        </Dialog.Header>
        <div class="flex flex-col gap-2">
            <Label for="library-name">{label}</Label>
            <Input
                id="library-name"
                bind:value={draft}
                autofocus
                onkeydown={(event) => {
                    if (event.key === 'Enter') {
                        save();
                    }
                }}
            />
        </div>
        <Dialog.Footer>
            <Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
            <Button onclick={save} disabled={draft.trim() === ''}>{saveLabel}</Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
