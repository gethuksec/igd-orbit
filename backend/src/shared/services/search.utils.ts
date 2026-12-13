/**
 * Flexible token-AND search helpers (IGDERP-392).
 *
 * Every word the user types must match (AND between words), while each
 * word may match ANY of the searched fields (OR across fields) in any
 * position. Matching is case-insensitive substring, so `65` also hits `65W`.
 *
 * Example: search="charger 65" over ['name', 'sku', 'barcode'] becomes:
 *   AND: [
 *     { OR: [ { name: { contains: "charger" } }, { sku: ... }, { barcode: ... } ] },
 *     { OR: [ { name: { contains: "65" } }, ... ] },
 *   ]
 *
 * So `CHARGER OPPO 65W` and `ADAPTOR CHARGER XIAOMI 65W` match (each word
 * found somewhere), while `CHARGER OPPO 33W` does not (no `65`).
 */

/** Split raw input into non-empty whitespace-separated tokens. */
export function splitSearchWords(
  search: string | undefined | null,
): string[] {
  if (!search) return [];
  return search.trim().split(/\s+/).filter((w) => w.length > 0);
}

/**
 * Build a Prisma WHERE filter that performs per-word AND search across
 * multiple FLAT fields.
 *
 * Single-word input keeps the legacy shape (`{ OR: [...] }`) so existing
 * call sites behave byte-identically. Multi-word input returns
 * `{ AND: [...] }` — assignable to `where.AND` or pushable into an
 * existing AND clause array.
 *
 * @param search - The raw search string from the user
 * @param fields - Array of flat field names to search across
 * @returns Prisma WhereInput or undefined when search/fields are empty
 */
export function buildPerWordSearch(
  search: string | undefined,
  fields: string[],
): Record<string, any> | undefined {
  const words = splitSearchWords(search);
  if (words.length === 0 || fields.length === 0) return undefined;

  if (words.length === 1) {
    const [word] = words;
    return {
      OR: fields.map((field) => ({
        [field]: { contains: word, mode: 'insensitive' as const },
      })),
    };
  }

  return {
    AND: words.map((word) => ({
      OR: fields.map((field) => ({
        [field]: { contains: word, mode: 'insensitive' as const },
      })),
    })),
  };
}

/**
 * Per-word AND over caller-built OR blocks — for searches that span
 * relation/nested fields (e.g. `employee.user.fullName`), where a flat
 * field list cannot express the filter.
 *
 * @param search - The raw search string from the user
 * @param orForWord - Builds the OR array for ONE word
 */
export function buildPerWordOrSearch(
  search: string | undefined,
  orForWord: (word: string) => Record<string, any>[],
): Record<string, any> | undefined {
  const words = splitSearchWords(search);
  if (words.length === 0) return undefined;
  if (words.length === 1) return { OR: orForWord(words[0]) };
  return { AND: words.map((word) => ({ OR: orForWord(word) })) };
}

/**
 * Rank rows so exact-phrase hits float to the top, then phrase-prefix
 * hits, then phrase-substring hits, then the rest (token-AND matches
 * whose words are scattered). Stable: input order kept within a tier.
 *
 * Apply to the rows of ONE page/endpoint response — it cannot pull hits
 * from pages that were never fetched.
 *
 * @param rows - Rows already filtered by the token-AND query
 * @param search - The raw search string from the user
 * @param getTexts - Extracts the searchable strings from a row
 */
export function rankByPhrase<T>(
  rows: T[],
  search: string | undefined | null,
  getTexts: (row: T) => (string | null | undefined)[],
): T[] {
  const phrase = (search ?? '').trim().toLowerCase();
  if (!phrase || rows.length < 2) return rows;

  const tierOf = (row: T): number => {
    const texts = getTexts(row)
      .map((t) => (t ?? '').toString().toLowerCase())
      .filter((t) => t.length > 0);
    if (texts.some((t) => t === phrase)) return 0;
    if (texts.some((t) => t.startsWith(phrase))) return 1;
    if (texts.some((t) => t.includes(phrase))) return 2;
    return 3;
  };

  return rows
    .map((row, index) => ({ row, index, tier: tierOf(row) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.row);
}
