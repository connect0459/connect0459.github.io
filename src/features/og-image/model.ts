import { toCardTitle } from './title';

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

export interface OgImageNode {
	readonly type: string;
	readonly props: {
		readonly style?: Readonly<Record<string, string | number>>;
		readonly src?: string;
		readonly children?:
			OgImageNode | string | readonly (OgImageNode | string)[];
	};
}

export interface OgImageCard {
	readonly title: string;
	readonly byline: string;
	readonly avatarSrc: string;
}

export const HOME_OG_IMAGE_PATH = '/og/index.png';

export function ogImagePath(slug: string): string {
	return `/og/${slug}.png`;
}

export function buildOgImageNode(card: OgImageCard): OgImageNode {
	return {
		type: 'div',
		props: {
			style: {
				display: 'flex',
				boxSizing: 'border-box',
				width: OG_IMAGE_WIDTH,
				height: OG_IMAGE_HEIGHT,
				padding: 40,
				backgroundImage: 'linear-gradient(135deg, #e8505b, #f9b97a)',
				color: '#121212',
				fontFamily: 'Noto Sans JP',
				fontWeight: 700,
			},
			children: {
				type: 'div',
				props: {
					style: {
						display: 'flex',
						flexDirection: 'column',
						justifyContent: 'space-between',
						flexGrow: 1,
						padding: '52px 60px 44px',
						background: '#ffffff',
						borderRadius: 24,
						boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
					},
					children: [
						{
							type: 'div',
							props: {
								style: {
									display: 'block',
									fontSize: 60,
									lineHeight: 1.45,
									lineClamp: 4,
									wordBreak: 'break-word',
								},
								children: toCardTitle(card.title),
							},
						},
						{
							type: 'div',
							props: {
								style: { display: 'flex', alignItems: 'center', gap: 24 },
								children: [
									{
										type: 'img',
										props: {
											src: card.avatarSrc,
											style: { width: 88, height: 88 },
										},
									},
									{
										type: 'div',
										props: {
											style: { fontSize: 36 },
											children: card.byline,
										},
									},
								],
							},
						},
					],
				},
			},
		},
	};
}
