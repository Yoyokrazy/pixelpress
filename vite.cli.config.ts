import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const OUT_DIR = 'dist-cli';
const ENTRY_FILE = 'pixelpress.js';

// `npm link` and `npm install -g` run the file directly, and each build writes
// a fresh one, so the executable bit has to be put back every time.
function executableEntry(): Plugin {
	return {
		name: 'pixelpress-cli-executable',
		async writeBundle() {
			await chmod(join(OUT_DIR, ENTRY_FILE), 0o755);
		},
	};
}

// Builds the command line (src/cli) for Node. Dependencies stay external, so
// the native SVG renderer is loaded from node_modules at run time.
export default defineConfig({
	publicDir: false,
	plugins: [executableEntry()],
	build: {
		ssr: 'src/cli/main.ts',
		outDir: OUT_DIR,
		target: 'node22',
		rollupOptions: {
			output: { entryFileNames: ENTRY_FILE },
		},
	},
});
