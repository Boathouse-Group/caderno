import { getContext, setContext } from 'svelte';
import type { NoteAt } from './refresh';

/** The note on screen, told by the notebook view's checks which note is at its path now. */
export interface OpenNote {
	/** The path as the person sees it (`@mount/…` inside a share or a team space). */
	path: string;
	/** The note at that path now, or null when the person can no longer open one there. */
	seen(at: NoteAt | null): void;
}

/** Links the note page to the layout's checks: the layout asks which note is at `current`'s path. */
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
