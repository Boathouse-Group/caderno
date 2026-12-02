/**
 * The renderer on the server: `render-core.ts` with KaTeX and every Prism language loaded at
 * once. The browser's render worker runs the same core and loads these parts when a note needs
 * them (decision 0149).
 */
import rehypeKatex from 'rehype-katex';
import { refractor } from 'refractor/all';
import { onlyRegisteredLanguages, useEngines } from './render-core.ts';

onlyRegisteredLanguages(refractor);
useEngines({ katex: rehypeKatex, prism: refractor });

export * from './render-core.ts';
