import { glob, readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { CliUsageError } from './args';
import { SUPPORTED_EXTENSIONS } from './inputs';

const GLOB_CHARACTERS = /[*?[\]{}]/;

/**
 * Turn what was typed into the list of files to read. A folder stands for the
 * supported images inside it, and a wildcard is expanded here because the
 * Windows shells pass `*.png` through as it is instead of expanding it.
 */
export async function expandInputs(inputs: readonly string[]): Promise<string[]> {
	const files: string[] = [];
	for (const input of inputs) {
		const kind = await kindOf(input);
		if (kind === 'file') {
			files.push(input);
		} else if (kind === 'directory') {
			const images = (await readdir(input, { withFileTypes: true }))
				.filter((entry) => entry.isFile() && SUPPORTED_EXTENSIONS.includes(extname(entry.name).toLowerCase()))
				.map((entry) => join(input, entry.name));
			if (images.length === 0) {
				throw new CliUsageError(`There are no PNG, JPEG or SVG files in "${input}".`);
			}
			files.push(...images.sort(naturalOrder));
		} else if (GLOB_CHARACTERS.test(input)) {
			const matches = await expandPattern(input);
			if (matches.length === 0) {
				throw new CliUsageError(`No files match "${input}".`);
			}
			files.push(...matches.sort(naturalOrder));
		} else {
			// Left for the loader, which reports a missing or unsupported file by name.
			files.push(input);
		}
	}
	return files;
}

async function kindOf(path: string): Promise<'file' | 'directory' | 'missing'> {
	try {
		const info = await stat(path);
		return info.isDirectory() ? 'directory' : 'file';
	} catch {
		return 'missing';
	}
}

async function expandPattern(input: string): Promise<string[]> {
	// Globs are written with forward slashes; a Windows path arrives with backslashes.
	const segments = (process.platform === 'win32' ? input.replaceAll('\\', '/') : input).split('/');
	const firstWild = segments.findIndex((segment) => GLOB_CHARACTERS.test(segment));
	const prefix = segments.slice(0, firstWild).join('/');
	// Searching from the fixed part of the path keeps drive letters out of the pattern.
	const base = firstWild === 0 ? '.' : prefix === '' || /^[A-Za-z]:$/.test(prefix) ? `${prefix}/` : prefix;
	const pattern = segments.slice(firstWild).join('/');

	const matches: string[] = [];
	for await (const match of glob(pattern, { cwd: base })) {
		const path = base === '.' ? match : join(base, match);
		if ((await kindOf(path)) === 'file') {
			matches.push(path);
		}
	}
	return matches;
}

/** Order names the way a person would: page-2 before page-10. */
function naturalOrder(a: string, b: string): number {
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
