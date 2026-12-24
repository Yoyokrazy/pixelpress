import { mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { version } from '../../package.json';
import { formatBytes } from '../lib/format';
import { buildPdfFromImages } from '../lib/imagesToPdf';
import type { ImageItem } from '../lib/types';
import { CliUsageError, HELP_TEXT, parseCliArgs } from './args';
import { expandInputs } from './expand';
import { loadImageItem } from './inputs';

export interface CliOutput {
	info(line: string): void;
	error(line: string): void;
}

/** Run the command line and return its exit code. */
export async function runCli(argv: readonly string[], output: CliOutput): Promise<number> {
	try {
		const command = parseCliArgs(argv);
		if (command.kind === 'help') {
			output.info(HELP_TEXT);
			return 0;
		}
		if (command.kind === 'version') {
			output.info(version);
			return 0;
		}

		const inputs = await expandInputs(command.inputs);
		await assertOutputIsNotAnInput(command.output, inputs);
		const items: ImageItem[] = [];
		for (const input of inputs) {
			items.push(await loadImageItem(input, command.svgScale));
		}
		const result = await buildPdfFromImages(items, command.options);
		try {
			await mkdir(dirname(command.output), { recursive: true });
			await writeFile(command.output, new Uint8Array(await result.blob.arrayBuffer()));
		} catch (error) {
			throw new Error(`Could not write "${command.output}": ${error instanceof Error ? error.message : String(error)}`);
		}
		const pages = result.pageCount === 1 ? '1 page' : `${result.pageCount} pages`;
		output.info(`Wrote ${command.output} · ${pages} · ${formatBytes(result.byteLength)}`);
		return 0;
	} catch (error) {
		if (error instanceof CliUsageError) {
			output.error(`${error.message}\nRun "pixelpress --help" for usage.`);
			return 2;
		}
		output.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
}

/**
 * Writing the PDF over one of its own inputs would destroy that image. The
 * output is compared by file identity, not by name, so a symlink, a hard link
 * or a different spelling of the same path is caught as well.
 */
async function assertOutputIsNotAnInput(output: string, inputs: readonly string[]): Promise<void> {
	const target = await fileIdentity(output);
	if (!target) {
		return;
	}
	for (const input of inputs) {
		const source = await fileIdentity(input);
		if (source && (source.path === target.path || (source.inode !== 0n && source.inode === target.inode && source.device === target.device))) {
			throw new CliUsageError(`The output "${output}" is one of the input images. Choose a different name for the PDF.`);
		}
	}
}

async function fileIdentity(path: string): Promise<{ path: string; device: bigint; inode: bigint } | undefined> {
	try {
		const info = await stat(path, { bigint: true });
		return { path: await realpath(path), device: info.dev, inode: info.ino };
	} catch {
		// A path that does not exist yet cannot be an input.
		return undefined;
	}
}
