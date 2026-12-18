import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_ORIENTATION, readExifOrientation } from '../lib/exif';
import { nextId } from '../lib/images';
import type { ImageItem } from '../lib/types';

const RASTER_TYPES: Record<string, 'image/png' | 'image/jpeg'> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.jpe': 'image/jpeg',
};

export const SUPPORTED_EXTENSIONS: readonly string[] = [...Object.keys(RASTER_TYPES), '.svg'];

/**
 * Read one input file into the item shape the PDF builder takes. Node has no
 * canvas, so only inputs that need no browser decode are supported: PNG and
 * JPEG are embedded as they are, and SVG is rendered to a PNG first.
 */
export async function loadImageItem(path: string, svgScale: number): Promise<ImageItem> {
	const name = basename(path);
	const extension = extname(path).toLowerCase();
	const type = RASTER_TYPES[extension];
	if (!type && extension !== '.svg') {
		throw new Error(`"${name}" is not supported on the command line, which takes PNG, JPEG and SVG. Other formats work in the web app.`);
	}

	let bytes: Uint8Array<ArrayBuffer>;
	let lastModified: number;
	try {
		bytes = new Uint8Array(await readFile(path));
		lastModified = (await stat(path)).mtimeMs;
	} catch {
		throw new Error(`Could not read "${path}"`);
	}
	if (!type) {
		return svgItem(name, bytes, lastModified, svgScale);
	}

	const file = new File([bytes], name, { type, lastModified });
	if ((await readExifOrientation(file)) !== DEFAULT_ORIENTATION) {
		// Applying the rotation needs a canvas; embedding the bytes would put the image in sideways.
		throw new Error(`"${name}" is rotated by its EXIF data, which the command line cannot apply. Convert it in the web app.`);
	}
	const size = type === 'image/png' ? pngSize(bytes) : await jpegSize(bytes);
	if (!size) {
		throw new Error(`Could not decode "${name}"`);
	}
	return toItem(file, type, size.width, size.height);
}

function svgItem(name: string, bytes: Uint8Array, lastModified: number, scale: number): ImageItem {
	let renderer: Resvg;
	try {
		renderer = new Resvg(Buffer.from(bytes), { fitTo: { mode: 'zoom', value: scale } });
	} catch (error) {
		throw new Error(`Could not render "${name}": ${error instanceof Error ? error.message : String(error)}`);
	}
	const png = new Uint8Array(renderer.render().asPng());
	const file = new File([png], name, { type: 'image/png', lastModified });
	// The item keeps the SVG's own size so pages are laid out to it; the PNG
	// carries `scale` times as many pixels, which is what keeps it sharp in print.
	return toItem(file, 'image/png', renderer.width, renderer.height);
}

function toItem(file: File, type: string, width: number, height: number): ImageItem {
	return {
		id: nextId('img'),
		file,
		name: file.name,
		size: file.size,
		lastModified: file.lastModified,
		previewUrl: '',
		width,
		height,
		rotation: 0,
		exifOrientation: DEFAULT_ORIENTATION,
		type,
	};
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	// Signature, then the IHDR chunk, whose first two fields are width and height.
	if (view.byteLength < 24 || view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452) {
		return null;
	}
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function jpegSize(bytes: Uint8Array): Promise<{ width: number; height: number } | null> {
	try {
		// pdf-lib only walks the JPEG's markers here, so this is cheap.
		const image = await (await PDFDocument.create()).embedJpg(bytes);
		return { width: image.width, height: image.height };
	} catch {
		return null;
	}
}
