import { getContext, setContext } from 'svelte';

/** The note on screen, told by the notebook view's checks what its current version is. */
export interface OpenNote {
	/** The path as the person sees it (`@mount/…` inside a share or a team space). */
	path: string;
	/** The note's current version, or null when the person can no longer open it there. */
	seen(version: number | null): void;
}

/** Links the note page to the layout's checks: the layout asks for the version of `current`. */
export class NoteWatch {
	current: OpenNote | null = null;

	/** Watches a note until the returned function runs. */
	watch(note: OpenNote): () => void {
		this.current = note;
		return () => {
			if (this.current === note) this.current = null;
		};
	}
}

const KEY = Symbol('note-watch');

export function provideNoteWatch(): NoteWatch {
	return setContext(KEY, new NoteWatch());
}

export function useNoteWatch(): NoteWatch | undefined {
	return getContext<NoteWatch | undefined>(KEY);
}
