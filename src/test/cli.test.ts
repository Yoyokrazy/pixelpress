// @vitest-environment node
import { link, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CliUsageError, parseCliArgs } from '../cli/args';
import { expandInputs } from '../cli/expand';
import { loadImageItem } from '../cli/inputs';
import { runCli } from '../cli/run';

// The first SVG render loads the system fonts, which takes several seconds on a cold Windows runner.
vi.setConfig({ testTimeout: 30_000 });

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#336699"/></svg>';

let dir: string;
let first: string;
let second: string;
let pages: string;

beforeAll(async () => {
	dir = await mkdtemp(join(tmpdir(), 'pixelpress-cli-'));
	first = join(dir, 'first.svg');
	second = join(dir, 'second.svg');
	await writeFile(first, SVG);
	await writeFile(second, SVG.replace('#336699', '#993366'));

	pages = join(dir, 'pages');
	await mkdir(join(pages, 'nested'), { recursive: true });
	for (const name of ['page-10.svg', 'page-2.svg', 'page-1.SVG', 'notes.txt', join('nested', 'page-3.svg')]) {
		await writeFile(join(pages, name), SVG);
	}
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

describe('expandInputs', () => {
	const names = (paths: string[]) => paths.map((path) => basename(path));

	it('takes the supported images in a folder, in the order a person would read them', async () => {
		expect(names(await expandInputs([pages]))).toEqual(['page-1.SVG', 'page-2.svg', 'page-10.svg']);
	});

	it('expands a wildcard itself, since Windows shells do not', async () => {
		expect(names(await expandInputs([join(pages, 'page-*')]))).toEqual(['page-1.SVG', 'page-2.svg', 'page-10.svg']);
		expect(names(await expandInputs([join(pages, '**', '*.svg')]))).toContain('page-3.svg');
	});

	it('keeps the order the inputs were given in', async () => {
		expect(names(await expandInputs([second, join(pages, 'page-1*'), first]))).toEqual([
			'second.svg', 'page-1.SVG', 'page-10.svg', 'first.svg',
		]);
	});

	it('says so when a pattern or folder has nothing to offer', async () => {
		await expect(expandInputs([join(pages, '*.png')])).rejects.toThrow(/No files match/);
		const empty = join(dir, 'empty');
		await mkdir(empty);
		await expect(expandInputs([empty])).rejects.toThrow(/no PNG, JPEG or SVG files/);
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

	it('creates the output folder and adds .pdf to a bare name', async () => {
		const out = join(dir, 'made', 'here', 'plan');
		const { info, output } = capture();
		expect(await runCli(['pdf', pages, '-o', out], output)).toBe(0);
		expect(info.join('\n')).toContain('3 pages');
		const pdf = await PDFDocument.load(await readFile(`${out}.pdf`));
		expect(pdf.getPageCount()).toBe(3);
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

	it('refuses to write the PDF over one of its inputs, however the output is spelled', async () => {
		const source = join(dir, 'keep.svg');
		const alias = join(dir, 'alias.svg');
		await writeFile(source, SVG);
		await link(source, alias);

		for (const out of [source, join(dir, 'pages', '..', 'keep.svg'), alias]) {
			const { error, output } = capture();
			expect(await runCli(['pdf', source, '-o', out], output)).toBe(2);
			expect(error.join('\n')).toContain('one of the input images');
		}
		expect(await readFile(source, 'utf8')).toBe(SVG);
	});
});
