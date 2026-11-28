import { defineParams } from '@sveltejs/kit/params';
import { isIconName } from '#lib/icons.ts';

export const params = defineParams({
	/** One of the icon file names (`src/lib/icons.ts`), such as `favicon.ico`. */
	icon: (param) => (isIconName(param) ? param : undefined)
});
