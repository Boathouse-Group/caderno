<!-- Fields as the pages write them, for theme.svelte.spec.ts. -->
<script lang="ts">
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';
</script>

<form novalidate>
	<Field>
		<FieldLabel>Email</FieldLabel>
		<FieldDescription>We send a link.</FieldDescription>
		<Input name="email" type="email" />
	</Field>
	<Field invalid>
		<FieldLabel>Name</FieldLabel>
		<Input name="name" />
		<FieldError match>Give it a name.</FieldError>
	</Field>
	<Field>
		<FieldLabel>Message</FieldLabel>
		<Textarea name="message" />
	</Field>
	<Field>
		<FieldLabel>Folder</FieldLabel>
		<FieldControl>
			{#snippet render({ props })}
				<select {...props} name="folder">
					<option value="a">A</option>
					<option value="b">B</option>
				</select>
			{/snippet}
		</FieldControl>
	</Field>
	<FieldSet aria-describedby="access-hint">
		<FieldLegend>Access</FieldLegend>
		<FieldDescription id="access-hint">Pick one.</FieldDescription>
		<label><input type="radio" name="access" value="read" /> Read</label>
	</FieldSet>
</form>
