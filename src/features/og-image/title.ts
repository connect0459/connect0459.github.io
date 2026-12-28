import { loadDefaultJapaneseParser } from 'budoux';

const UNDRAWABLE =
	/\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F/gu;

const ZERO_WIDTH_SPACE = '\u200B';
const WORD_JOINER = '\u2060';
const LONGEST_UNBREAKABLE_PHRASE = 16;

const parser = loadDefaultJapaneseParser();

function withoutEmoji(text: string): string {
	return text.replace(UNDRAWABLE, '').replace(/\s+/g, ' ').trim();
}

function unbreakable(phrase: string): string {
	const characters = [...phrase];
	return characters.length > LONGEST_UNBREAKABLE_PHRASE
		? phrase
		: characters.join(WORD_JOINER);
}

/** Prepares a title so that it can be drawn and wraps between Japanese phrases. */
export function toCardTitle(title: string): string {
	return parser
		.parse(withoutEmoji(title))
		.map(unbreakable)
		.join(ZERO_WIDTH_SPACE);
}
