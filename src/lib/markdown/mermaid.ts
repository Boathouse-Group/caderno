/**
 * Client-side Mermaid rendering for the note reader. The server leaves Mermaid blocks
 * as `<pre><code class="language-mermaid">`; this replaces each one with its diagram.
 */

let counter = 0;

function token(name: string, fallback: string): string {
	const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	return value || fallback;
}

let ready: Promise<typeof import('mermaid').default> | undefined;

function loadMermaid() {
	ready ??= import('mermaid').then(({ default: mermaid }) => {
		const ink = token('--color-ink', '#1a1d24');
		const paper = token('--color-paper', '#ffffff');
		const navy = token('--color-navy', '#123e86');
		const selection = token('--color-selection', '#e4f2fd');
		const wash = token('--color-wash', '#f4f5f7');
		mermaid.initialize({
			startOnLoad: false,
			securityLevel: 'strict',
			theme: 'base',
			fontFamily: token('--font-sans', 'sans-serif'),
			themeVariables: {
				background: paper,
				fontFamily: token('--font-sans', 'sans-serif'),
				fontSize: '17px',
				primaryColor: selection,
				primaryTextColor: ink,
				primaryBorderColor: navy,
				secondaryColor: token('--color-sky', '#89cdfc'),
				secondaryTextColor: ink,
				secondaryBorderColor: navy,
				tertiaryColor: wash,
				tertiaryTextColor: ink,
				tertiaryBorderColor: navy,
				lineColor: ink,
				textColor: ink,
				noteBkgColor: wash,
				noteTextColor: ink,
				noteBorderColor: token('--color-line-strong', '#c3c7d0'),
				actorBkg: selection,
				actorBorder: navy,
				signalColor: ink,
				clusterBkg: wash,
				clusterBorder: token('--color-line-strong', '#c3c7d0')
			}
		});
		return mermaid;
	});
	return ready;
}

/**
 * Mermaid draws a diagram at most at its natural width and shrinks it to fit the column, which
 * makes its text unreadable on a phone. The diagram keeps its natural size instead, and its
 * box scrolls sideways when it is wider than the column.
 */
function keepNaturalSize(svg: SVGSVGElement | null): void {
	if (!svg) return;
	const natural = Number.parseFloat(svg.style.maxWidth);
	if (!Number.isFinite(natural) || natural <= 0) return;
	svg.style.width = `${natural}px`;
	svg.style.maxWidth = 'none';
}

/** Renders every Mermaid block inside `container`. Failed diagrams keep their source and get a note. */
export async function renderMermaidBlocks(
	container: HTMLElement,
	errorLabel: string,
	isCancelled: () => boolean
): Promise<void> {
	const blocks = [...container.querySelectorAll<HTMLElement>('pre > code.language-mermaid')];
	if (blocks.length === 0) return;
	const mermaid = await loadMermaid();

	for (const code of blocks) {
		if (isCancelled()) return;
		const pre = code.parentElement;
		if (!pre) continue;
		const source = code.textContent ?? '';
		const id = `mermaid-${++counter}`;
		try {
			const { svg } = await mermaid.render(id, source);
			if (isCancelled()) return;
			const figure = document.createElement('div');
			figure.className = 'mermaid-diagram';
			// Mermaid sanitises its own output when securityLevel is 'strict'.
			figure.innerHTML = svg;
			keepNaturalSize(figure.querySelector('svg'));
			pre.replaceWith(figure);
		} catch {
			// A failed render can leave its scratch element in the body.
			document.getElementById(`d${id}`)?.remove();
			const note = document.createElement('p');
			note.className = 'text-base text-danger';
			note.textContent = errorLabel;
			pre.after(note);
		}
	}
}
