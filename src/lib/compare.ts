import { countWords, type Extraction } from "./extract";

export interface Comparison {
  /** Share of the rendered page's text that is also in the raw HTML (0 to 1). */
  textCoverage: number;
  rawWords: number;
  renderedWords: number;
  /** Text blocks that only appear after JavaScript runs. */
  missingBlocks: string[];
  missingWords: number;
  missingHeadings: { level: number; text: string }[];
  /** Internal links only discoverable after JavaScript runs. */
  missingInternalLinks: string[];
  titleDiffers: boolean;
  descriptionDiffers: boolean;
  structuredDataOnlyRendered: string[];
}

const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Compare what a non-rendering crawler gets (raw HTML) with what a browser
 * shows after JavaScript (rendered DOM). Matching is by text block, so small
 * markup differences don't count as missing content.
 */
export function compare(raw: Extraction, rendered: Extraction): Comparison {
  const rawText = key(raw.text);
  let total = 0;
  let missingWords = 0;
  const missingBlocks: string[] = [];
  for (const block of rendered.blocks) {
    const w = countWords(block);
    total += w;
    if (!rawText.includes(key(block))) {
      missingWords += w;
      missingBlocks.push(block);
    }
  }
  // Blocks can overlap (a link inside a list item), so also bound by word totals.
  const coverage = total === 0 ? 1 : Math.max(0, Math.min(1, (total - missingWords) / total));

  const rawHeadings = new Set(raw.headings.map((h) => key(h.text)));
  const rawLinks = new Set(raw.links.map((l) => l.href));
  const rawTypes = new Set(raw.structuredData.types);

  return {
    textCoverage: coverage,
    rawWords: raw.wordCount,
    renderedWords: rendered.wordCount,
    missingBlocks,
    missingWords,
    missingHeadings: rendered.headings.filter((h) => !rawHeadings.has(key(h.text))),
    missingInternalLinks: rendered.links.filter((l) => l.internal && !rawLinks.has(l.href)).map((l) => l.href),
    titleDiffers: (raw.title ?? "") !== (rendered.title ?? ""),
    descriptionDiffers: (raw.metaDescription ?? "") !== (rendered.metaDescription ?? ""),
    structuredDataOnlyRendered: rendered.structuredData.types.filter((t) => !rawTypes.has(t)),
  };
}
