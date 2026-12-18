// @vitest-environment node
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CliUsageError, parseCliArgs } from '../cli/args';
import { loadImageItem } from '../cli/inputs';
import { runCli } from '../cli/run';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#336699"/></svg>';

let dir: string;
let first: string;
let second: string;

beforeAll(async () => {
	dir = await mkdtemp(join(tmpdir(), 'pixelpress-cli-'));
	first = join(dir, 'first.svg');
	second = join(dir, 'second.svg');
	await writeFile(first, SVG);
	await writeFile(second, SVG.replace('#336699', '#993366'));
});

afterAll(async () => {
	await rm(dir, { recursive: true, force: true });
});

function capture() {
	const info: string[] = [];
	const error: string[] = [];
	return { info, error, output: { info: (line: string) => info.push(line), error: (line: string) => error.push(line) } };
}

async function pngWidth(file: File): Promise<number> {
	return new DataView(await file.arrayBuffer()).getUint32(16);
}

describe('parseCliArgs', () => {
	it('maps the pdf flags onto build options', () => {
		const command = parseCliArgs([
			'pdf', 'a.svg', 'b.png', '-o', 'out/plan.pdf',
			'--page-size', 'letter', '--orientation', 'landscape', '--margin', '8',
			'--per-page', '2', '--background', 'fbfaf6', '--svg-scale', '2', '--title', 'Plan',
		]);
		expect(command).toMatchObject({
			kind: 'pdf',
			inputs: ['a.svg', 'b.png'],
			output: 'out/plan.pdf',
			svgScale: 2,
			options: {
				pageSizeId: 'letter',
				orientation: 'landscape',
				marginMm: 8,
				imagesPerPage: 2,
				backgroundColor: '#fbfaf6',
				title: 'Plan',
				fileName: 'plan.pdf',
			},
		});
	});

	it.each([
		[['pdf', 'a.svg'], /-o/],
		[['pdf', '-o', 'x.pdf'], /at least one image/],
		[['pdf', 'a.svg', '-o', 'x.pdf', '--page-size', 'a9'], /--page-size/],
		[['pdf', 'a.svg', '-o', 'x.pdf', '--per-page', '3'], /--per-page/],
		[['pdf', 'a.svg', '-o', 'x.pdf', '--margin', '-1'], /--margin/],
		[['pdf', 'a.svg', '-o', 'x.pdf', '--svg-scale', '0'], /--svg-scale/],
		[['pdf', 'a.svg', '-o', 'x.pdf', '--nope'], /nope/],
		[['merge', 'a.pdf'], /Unknown command/],
	])('rejects %j as a usage error', (argv, message) => {
		expect(() => parseCliArgs(argv)).toThrow(CliUsageError);
		expect(() => parseCliArgs(argv)).toThrow(message);
	});
});

describe('loadImageItem', () => {
	it('renders an SVG at the requested scale but keeps its own size for layout', async () => {
		const item = await loadImageItem(first, 3);
		expect(item).toMatchObject({ name: 'first.svg', type: 'image/png', width: 200, height: 100 });
		expect(await pngWidth(item.file)).toBe(600);
	});

	it('reads the pixel size of a PNG', async () => {
		const png = join(dir, 'raster.png');
		await writeFile(png, new Uint8Array(await (await loadImageItem(first, 2)).file.arrayBuffer()));
		expect(await loadImageItem(png, 3)).toMatchObject({ type: 'image/png', width: 400, height: 200 });
	});
});

describe('runCli', () => {
	it('writes several SVGs into one PDF, one per page', async () => {
		const out = join(dir, 'auto.pdf');
		const { info, output } = capture();
		expect(await runCli(['pdf', first, second, '-o', out], output)).toBe(0);
		expect(info.join('\n')).toContain('2 pages');

		const pdf = await PDFDocument.load(await readFile(out));
		expect(pdf.getPages().map((page) => page.getSize())).toEqual([
			{ width: 200, height: 100 },
			{ width: 200, height: 100 },
		]);
	});

	it('honours an explicit page size and orientation', async () => {
		const out = join(dir, 'letter.pdf');
		expect(await runCli(['pdf', first, '-o', out, '--page-size', 'letter', '--orientation', 'landscape'], capture().output)).toBe(0);
		const pdf = await PDFDocument.load(await readFile(out));
		expect(pdf.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
	});

	it('fails without writing a file for an unsupported format or a usage error', async () => {
		const out = join(dir, 'never.pdf');
		const unsupported = capture();
		expect(await runCli(['pdf', join(dir, 'photo.webp'), '-o', out], unsupported.output)).toBe(1);
		expect(unsupported.error.join('\n')).toContain('PNG, JPEG and SVG');

		const usage = capture();
		expect(await runCli(['pdf', first], usage.output)).toBe(2);
		expect(usage.error.join('\n')).toContain('--help');
		await expect(stat(out)).rejects.toThrow();
	});
});
