import { readFile } from 'node:fs/promises';
import path from 'node:path';
import satori from 'satori';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	OG_IMAGE_HEIGHT,
	OG_IMAGE_WIDTH,
	buildOgImageNode,
} from '../features/og-image/model';

const TITLE_RIGHT_EDGE = 1100;

let font: Buffer;

beforeAll(async () => {
	font = await readFile(
		path.resolve(process.cwd(), 'src/assets/fonts/NotoSansJP-Bold.otf'),
	);
});

async function layOut(title: string) {
	const boxes: { right: number; bottom: number }[] = [];
	const svg = await satori(
		buildOgImageNode({
			title,
			byline: 'connect0459',
			avatarSrc:
				'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
		}) as Parameters<typeof satori>[0],
		{
			width: OG_IMAGE_WIDTH,
			height: OG_IMAGE_HEIGHT,
			embedFont: false,
			fonts: [{ name: 'Noto Sans JP', data: font, weight: 700 }],
			onNodeDetected: (node) =>
				boxes.push({
					right: node.left + node.width,
					bottom: node.top + node.height,
				}),
		},
	);

	const titleTexts = [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)]
		.map(([, attributes, content]) => {
			const attribute = (name: string) =>
				Number(new RegExp(`(?:^| )${name}="([\\d.]+)"`).exec(attributes)?.[1]);
			return {
				content: content.replace(/[\u200B\u2060]/g, ''),
				fontSize: attribute('font-size'),
				right: attribute('x') + attribute('width'),
				y: attribute('y'),
			};
		})
		.filter((text) => text.fontSize === 60);

	const lines = new Map<number, string>();
	for (const text of titleTexts) {
		lines.set(text.y, (lines.get(text.y) ?? '') + text.content);
	}

	return {
		boxes,
		lines: [...lines.values()].map((line) => line.trim()),
		titleRight: Math.max(...titleTexts.map((text) => text.right)),
	};
}

describe('OGP image layout', () => {
	it('keeps the title and the author inside the image', async () => {
		const { boxes } = await layOut(
			'年末年始は花札をやろう！MoonBitで花札ゲームを書く',
		);

		expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(
			OG_IMAGE_WIDTH,
		);
		expect(Math.max(...boxes.map((box) => box.bottom))).toBeLessThanOrEqual(
			OG_IMAGE_HEIGHT,
		);
	});

	it('wraps a Japanese title between phrases', async () => {
		const { lines } = await layOut(
			'年末年始は花札をやろう！MoonBitで花札ゲームを書く',
		);

		expect(lines).toEqual([
			'年末年始は花札をやろう！',
			'MoonBitで花札ゲームを書く',
		]);
	});

	it.each([
		['Japanese', 'ア'.repeat(60)],
		['Latin', 'a'.repeat(120)],
	])(
		'wraps a %s phrase that is longer than a line within the card',
		async (_, title) => {
			const { titleRight } = await layOut(title);

			expect(titleRight).toBeLessThanOrEqual(TITLE_RIGHT_EDGE);
		},
	);

	it('cuts a very long title off at four lines', async () => {
		const { lines } = await layOut('花札を遊ぶ。'.repeat(60));

		expect(lines).toHaveLength(4);
	});
});
