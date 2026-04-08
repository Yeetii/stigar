<script lang="ts">
    import { AlertDialog as AlertDialogPrimitive } from 'bits-ui';

    let { ...restProps }: AlertDialogPrimitive.PortalProps = $props();
</script>

<AlertDialogPrimitive.Portal {...restProps}>
    <slot />
</AlertDialogPrimitive.Portal>
