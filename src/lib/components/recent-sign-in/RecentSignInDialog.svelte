<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogTitle
	} from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import RecentSignInSteps from './RecentSignInSteps.svelte';
	import type { RecentSignIn } from './recent-sign-in.svelte';

	/** The recent sign-in, in place: the action waits for it, then goes on. */
	interface Props {
		recent: RecentSignIn;
		email: string;
		hasPasskey: boolean;
		/** What the window says the action is; a change of settings by default. */
		description?: string;
	}

	let { recent, email, hasPasskey, description }: Props = $props();
</script>

<Dialog
	bind:open={recent.open}
	onOpenChange={(open) => {
		if (!open) recent.finish(false);
	}}
>
	<DialogBackdrop />
	<DialogContent data-testid="recent-sign-in-dialog">
		<DialogTitle>{m.instance_reauth_title()}</DialogTitle>
		<DialogDescription>{description ?? m.admin_reauth_dialog_body()}</DialogDescription>
		<RecentSignInSteps {email} {hasPasskey} onconfirmed={() => recent.finish(true)} />
		<DialogClose data-variant="icon" aria-label={m.common_close()}>
			<X aria-hidden="true" />
		</DialogClose>
	</DialogContent>
</Dialog>
