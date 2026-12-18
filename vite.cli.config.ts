import { chmod, readFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import rootPackage from './package.json' with { type: 'json' };

const OUT_DIR = 'dist-cli';
const ENTRY_FILE = 'pixelpress.js';

/**
 * Makes `dist-cli/` a package of its own, so `npm pack ./dist-cli` gives a
 * tarball that installs the command without the web app's dependencies. Its
 * manifest lists only the packages the built file imports.
 */
function standalonePackage(): Plugin {
	return {
		name: 'pixelpress-cli-package',
		async generateBundle(_options, bundle) {
			const imported = new Set<string>();
			for (const chunk of Object.values(bundle)) {
				if (chunk.type === 'chunk') {
					[...chunk.imports, ...chunk.dynamicImports].forEach((id) => imported.add(packageName(id)));
				}
			}
			const dependencies: Record<string, string> = {};
			for (const name of [...imported].sort()) {
				if (name.startsWith('node:') || builtinModules.includes(name)) {
					continue;
				}
				const range = (rootPackage.dependencies as Record<string, string>)[name];
				if (!range) {
					this.error(`The command line imports "${name}", which is not in package.json dependencies.`);
				}
				dependencies[name] = range;
			}

			const manifest = {
				name: rootPackage.name,
				version: rootPackage.version,
				description: 'Build a PDF from PNG, JPEG and SVG files on the command line',
				license: rootPackage.license,
				repository: rootPackage.repository,
				type: 'module',
				bin: { pixelpress: ENTRY_FILE },
				engines: rootPackage.engines,
				dependencies,
			};
			this.emitFile({ type: 'asset', fileName: 'package.json', source: `${JSON.stringify(manifest, null, 2)}\n` });
			this.emitFile({ type: 'asset', fileName: 'LICENSE', source: await readFile('LICENSE', 'utf8') });
		},
		// `npm link` and `npm install -g` run the file directly, and each build
		// writes a fresh one, so the executable bit has to be put back every time.
		async writeBundle() {
			await chmod(join(OUT_DIR, ENTRY_FILE), 0o755);
		},
	};
}

/** `@scope/name/deep/path` and `name/deep/path` both belong to one package. */
function packageName(id: string): string {
	const parts = id.split('/');
	return id.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? id);
}

// Builds the command line (src/cli) for Node. Dependencies stay external, so
// the native SVG renderer is loaded from node_modules at run time.
export default defineConfig({
	publicDir: false,
	plugins: [standalonePackage()],
	build: {
		ssr: 'src/cli/main.ts',
		outDir: OUT_DIR,
		target: 'node22',
		rollupOptions: {
			output: { entryFileNames: ENTRY_FILE },
		},
	},
});
