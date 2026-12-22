export const DEFAULT_CONTEXT_CHARS = 1200;
export const MAX_CONTEXT_CHARS = 4000;
export const DEFAULT_MAX_MATCHES = 10;
export const MAX_MAX_MATCHES = 50;
export const DEFAULT_LIMIT = 20000;
export const MAX_LIMIT = 40000;
const PASSAGE_BUDGET = 40000;

export interface DocumentContentArgs {
  query?: string;
  context_chars?: number;
  max_matches?: number;
  offset?: number;
  limit?: number;
}

interface FoldedText {
  text: string;
  origin: number[];
}

const COMBINING_MARKS = /[̀-ͯ]/g;

function fold(source: string): FoldedText {
  let text = "";
  const origin: number[] = [];
  let lastWasSpace = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (/\s/.test(char)) {
      if (!lastWasSpace) {
        text += " ";
        origin.push(i);
        lastWasSpace = true;
      }
      continue;
    }
    lastWasSpace = false;
    const folded = char.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
    for (const unit of folded) {
      text += unit;
      origin.push(i);
    }
  }
  return { text, origin };
}

interface Match {
  start: number;
  end: number;
}

function findMatches(content: string, query: string): Match[] {
  const needle = fold(query.trim()).text;
  if (!needle) return [];
  const haystack = fold(content);
  const matches: Match[] = [];
  let from = 0;
  while (from <= haystack.text.length - needle.length) {
    const index = haystack.text.indexOf(needle, from);
    if (index === -1) break;
    const last = index + needle.length - 1;
    matches.push({
      start: haystack.origin[index],
      end: haystack.origin[last] + 1,
    });
    from = index + needle.length;
  }
  return matches;
}

interface Passage {
  start: number;
  end: number;
  matchStarts: number[];
}

function mergePassages(
  matches: Match[],
  contextChars: number,
  totalLength: number
): Passage[] {
  const passages: Passage[] = [];
  for (const match of matches) {
    const start = Math.max(0, match.start - contextChars);
    const end = Math.min(totalLength, match.end + contextChars);
    const previous = passages[passages.length - 1];
    if (previous && start <= previous.end) {
      previous.end = Math.max(previous.end, end);
      previous.matchStarts.push(match.start);
    } else {
      passages.push({ start, end, matchStarts: [match.start] });
    }
  }
  return passages;
}

function title(doc: { id: number; title: string }): string {
  return `Document ${doc.id} "${doc.title}"`;
}

export function formatDocumentContent(
  doc: { id: number; title: string; content: string | null },
  args: DocumentContentArgs
): string {
  const content = doc.content ?? "";
  const total = content.length;
  const label = title(doc);

  if (args.query !== undefined && args.query.trim() !== "") {
    return formatQuery(label, content, total, args);
  }

  const offset = args.offset ?? 0;
  const requested = args.limit ?? DEFAULT_LIMIT;
  const limit = Math.min(requested, MAX_LIMIT);
  const capNote =
    requested > MAX_LIMIT ? ` (limit capped at ${MAX_LIMIT})` : "";

  if (total === 0) {
    return `${label} | total length 0 chars | the document has no OCR text.`;
  }
  if (offset >= total) {
    return `${label} | total length ${total} chars | offset ${offset} is past the end of the document, nothing to show. Use an offset below ${total}.`;
  }

  const end = Math.min(total, offset + limit);
  const next =
    end >= total ? "end of document" : `next offset ${end}`;
  const header = `${label} | total length ${total} chars | showing chars ${offset}-${end}${capNote} | ${next}`;
  return `${header}\n\n${content.slice(offset, end)}`;
}

function formatQuery(
  label: string,
  content: string,
  total: number,
  args: DocumentContentArgs
): string {
  const query = args.query!.trim();
  const contextChars = Math.min(
    args.context_chars ?? DEFAULT_CONTEXT_CHARS,
    MAX_CONTEXT_CHARS
  );
  const maxMatches = args.max_matches ?? DEFAULT_MAX_MATCHES;

  const matches = findMatches(content, query);
  if (matches.length === 0) {
    return `${label} | total length ${total} chars | query "${query}": 0 matches. The term does not occur in this document's OCR text (case, accents and whitespace differences are ignored).`;
  }

  const offset = args.offset ?? 0;
  const eligible = matches.filter((match) => match.start >= offset);
  if (eligible.length === 0) {
    return `${label} | total length ${total} chars | query "${query}": ${matches.length} matches, none at or after offset ${offset}.`;
  }

  const passages = mergePassages(
    eligible.slice(0, maxMatches),
    contextChars,
    total
  );

  const blocks: string[] = [];
  let used = 0;
  let shownMatches = 0;
  for (const [index, passage] of passages.entries()) {
    const room = PASSAGE_BUDGET - used - 100;
    if (room <= 0) break;
    const end = Math.min(passage.end, passage.start + room);
    if (blocks.length > 0 && end < passage.end) break;
    const matchStarts = passage.matchStarts.filter((start) => start < end);
    const where = matchStarts.length === 1 ? "match at" : "matches at";
    const block = `--- passage ${index + 1} | chars ${passage.start}-${end} | ${where} ${matchStarts.join(", ")} ---\n${content.slice(passage.start, end)}`;
    blocks.push(block);
    used += block.length;
    shownMatches += matchStarts.length;
  }

  const more =
    shownMatches < eligible.length
      ? ` More matches follow; repeat the query with offset ${eligible[shownMatches].start} to continue.`
      : "";
  const header = `${label} | total length ${total} chars | query "${query}": ${matches.length} matches, showing ${shownMatches} in ${blocks.length} passages${offset > 0 ? ` from offset ${offset}` : ""}.${more}`;
  return `${header}\n\n${blocks.join("\n\n")}`;
}
