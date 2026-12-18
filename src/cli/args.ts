import { parseArgs } from 'node:util';
import { basename, extname } from 'node:path';
import { DEFAULT_PDF_OPTIONS } from '../lib/imagesToPdf';
import { CUSTOM_PAGE_SIZE, PAGE_SIZES } from '../lib/pageSizes';
import type { FitMode, Orientation, PdfBuildOptions } from '../lib/types';

/** A mistake in how the command was invoked; reported without a stack trace. */
export class CliUsageError extends Error {}

export type CliCommand =
	| { kind: 'help' }
	| { kind: 'version' }
	| {
			kind: 'pdf';
			inputs: string[];
			output: string;
			/** Pixels rendered per SVG unit. */
			svgScale: number;
			options: PdfBuildOptions;
	  };

const PAGE_SIZE_IDS = PAGE_SIZES.map((preset) => preset.id).filter((id) => id !== CUSTOM_PAGE_SIZE);
const ORIENTATIONS: readonly Orientation[] = ['auto', 'portrait', 'landscape'];
const FIT_MODES: readonly FitMode[] = ['contain', 'cover', 'stretch'];
const PER_PAGE: readonly PdfBuildOptions['imagesPerPage'][] = [1, 2, 4, 6, 9];
export const DEFAULT_SVG_SCALE = 3;
const MAX_SVG_SCALE = 8;

export const HELP_TEXT = `PixelPress command line

Usage:
  pixelpress pdf <image, folder or pattern...> -o <file.pdf> [options]

Combines PNG, JPEG and SVG files into one PDF, one image per page, in the
order given. A folder adds the images inside it and a pattern such as *.png
adds every match, both sorted by name. Everything runs on this machine.

Examples:
  pixelpress pdf front.png back.png -o card.pdf
  pixelpress pdf scans -o scans.pdf --page-size a4 --margin 10
  pixelpress pdf "drawings/*.svg" -o drawings.pdf --page-size letter --orientation landscape

Options:
  -o, --output <file>       PDF to write (required)
      --page-size <id>      ${PAGE_SIZE_IDS.join(', ')}  (default: auto, the page hugs the image)
      --orientation <mode>  ${ORIENTATIONS.join(', ')}  (default: auto)
      --margin <mm>         Margin around each page (default: 0)
      --fit <mode>          ${FIT_MODES.join(', ')}  (default: contain)
      --background <hex>    Page colour as a hex code without the #, e.g. f5f5f5  (default: ffffff)
      --per-page <n>        Images per page: ${PER_PAGE.join(', ')}  (default: 1)
      --svg-scale <n>       Pixels rendered per SVG unit (default: ${DEFAULT_SVG_SCALE})
      --title <text>        Document title
      --author <text>       Document author
      --subject <text>      Document subject
      --keywords <a,b>      Comma-separated keywords
  -h, --help                Show this help
  -V, --version             Show the version
`;

export function parseCliArgs(argv: readonly string[]): CliCommand {
	let parsed;
	try {
		parsed = parseArgs({
			args: [...argv],
			allowPositionals: true,
			options: {
				output: { type: 'string', short: 'o' },
				'page-size': { type: 'string' },
				orientation: { type: 'string' },
				margin: { type: 'string' },
				fit: { type: 'string' },
				background: { type: 'string' },
				'per-page': { type: 'string' },
				'svg-scale': { type: 'string' },
				title: { type: 'string' },
				author: { type: 'string' },
				subject: { type: 'string' },
				keywords: { type: 'string' },
				help: { type: 'boolean', short: 'h' },
				version: { type: 'boolean', short: 'V' },
			},
		});
	} catch (error) {
		throw new CliUsageError(error instanceof Error ? error.message : String(error));
	}

	const { values, positionals } = parsed;
	if (values.version) {
		return { kind: 'version' };
	}
	const [command, ...inputs] = positionals;
	if (values.help || command === undefined || command === 'help') {
		return { kind: 'help' };
	}
	if (command !== 'pdf') {
		throw new CliUsageError(`Unknown command "${command}". The only command is "pdf".`);
	}
	if (inputs.length === 0) {
		throw new CliUsageError('Give at least one image to put in the PDF.');
	}
	if (!values.output) {
		throw new CliUsageError('Say where to write the PDF with -o <file.pdf>.');
	}

	return {
		kind: 'pdf',
		inputs,
		// A name typed without an extension still opens as a PDF.
		output: extname(values.output) === '' ? `${values.output}.pdf` : values.output,
		svgScale: numberOption('--svg-scale', values['svg-scale'], DEFAULT_SVG_SCALE, (n) => n > 0 && n <= MAX_SVG_SCALE, `greater than 0 and at most ${MAX_SVG_SCALE}`),
		options: {
			...DEFAULT_PDF_OPTIONS,
			pageSizeId: oneOf('--page-size', values['page-size'], PAGE_SIZE_IDS, DEFAULT_PDF_OPTIONS.pageSizeId),
			orientation: oneOf('--orientation', values.orientation, ORIENTATIONS, DEFAULT_PDF_OPTIONS.orientation),
			marginMm: numberOption('--margin', values.margin, DEFAULT_PDF_OPTIONS.marginMm, (n) => n >= 0, '0 or more'),
			fit: oneOf('--fit', values.fit, FIT_MODES, DEFAULT_PDF_OPTIONS.fit),
			backgroundColor: hexColor(values.background, DEFAULT_PDF_OPTIONS.backgroundColor),
			imagesPerPage: perPage(values['per-page']),
			title: values.title ?? '',
			author: values.author ?? '',
			subject: values.subject ?? '',
			keywords: values.keywords ?? '',
			fileName: basename(values.output),
		},
	};
}

function oneOf<T extends string>(flag: string, value: string | undefined, allowed: readonly T[], fallback: T): T {
	if (value === undefined) {
		return fallback;
	}
	const match = allowed.find((candidate) => candidate === value);
	if (match === undefined) {
		throw new CliUsageError(`${flag} must be one of: ${allowed.join(', ')}. Got "${value}".`);
	}
	return match;
}

function numberOption(
	flag: string,
	value: string | undefined,
	fallback: number,
	isValid: (n: number) => boolean,
	expected: string,
): number {
	if (value === undefined) {
		return fallback;
	}
	const n = Number(value);
	if (value.trim() === '' || !Number.isFinite(n) || !isValid(n)) {
		throw new CliUsageError(`${flag} must be a number, ${expected}. Got "${value}".`);
	}
	return n;
}

function perPage(value: string | undefined): PdfBuildOptions['imagesPerPage'] {
	if (value === undefined) {
		return DEFAULT_PDF_OPTIONS.imagesPerPage;
	}
	const match = PER_PAGE.find((candidate) => String(candidate) === value);
	if (match === undefined) {
		throw new CliUsageError(`--per-page must be one of: ${PER_PAGE.join(', ')}. Got "${value}".`);
	}
	return match;
}

function hexColor(value: string | undefined, fallback: string): string {
	if (value === undefined) {
		return fallback;
	}
	if (!/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
		throw new CliUsageError(`--background must be a hex colour such as ffffff. Got "${value}".`);
	}
	return value.startsWith('#') ? value : `#${value}`;
}
