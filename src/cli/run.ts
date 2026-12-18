import { mkdir, writeFile } from 'node:fs/promises';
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

		const items: ImageItem[] = [];
		for (const input of await expandInputs(command.inputs)) {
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
