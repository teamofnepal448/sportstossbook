export type TossDecision = "BAT" | "BOWL" | null;

export interface ParsedTossResult {
  rawLine: string;
  cleanedLine: string;
  winningTeam: string;
  normalizedTeam: string;
  decision: TossDecision;
}

export interface OpenMatchCandidate {
  id: number;
  teamA: string;
  teamB: string;
  status: string;
  league?: string;
}

export type ContestMatchOutcome =
  | {
      status: "matched";
      match: OpenMatchCandidate;
      side: "A" | "B";
      matchedTeam: string;
    }
  | {
      status: "ambiguous";
      reason: string;
      candidateMatchIds: number[];
    }
  | {
      status: "unmatched";
      reason: string;
    };

const TOSS_RESULT_REGEX =
  /^(.+?)\s+(?:HAVE\s+)?WON\s+THE\s+TOSS(?:\s+AND\s+(?:DECIDED|OPTED|CHOSE)\s+TO\s+(BAT|BOWL)(?:\s+FIRST)?)?$/i;

/**
 * Strips emojis, country flags, checkmarks, trademark symbols, and extra punctuation
 * from a Telegram line while preserving team words and basic hyphens/letters/digits.
 */
export function stripEmojisAndSymbols(input: string): string {
  return String(input || "")
    // Remove regional indicator pairs (country flags) and pictographic emojis
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, " ")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, " ")
    .replace(/[\u{2600}-\u{27BF}]/gu, " ")
    .replace(/[\u{FE00}-\u{FE0F}\u{200D}]/gu, "")
    // Remove checkmarks, trademark symbols, stars, bullets
    .replace(/[™®©✓✔✅☑❌✕✖⭐⚡🔥🏏🏆👑📌⚠️]/g, " ")
    // Replace punctuation (except hyphen and apostrophe inside names) with spaces
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    // Collapse whitespace and trim stray leading/trailing hyphens or apostrophes
    .replace(/\s+/g, " ")
    .replace(/^[\s'-]+|[\s'-]+$/g, "")
    .trim();
}

/**
 * Normalizes a team name for reliable matching:
 * - Strips emojis/symbols and lowercases
 * - Replaces punctuation with spaces
 * - Treats "- W", "W", and "WOMEN" as equivalent ("women")
 */
export function normalizeTeamName(name: string): string {
  const cleaned = stripEmojisAndSymbols(name)
    .toLowerCase()
    .replace(/[-']/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const tokens = cleaned.split(" ").map((tok) => {
    if (tok === "w" || tok === "woman" || tok === "womens" || tok === "women") {
      return "women";
    }
    return tok;
  });

  return tokens.join(" ").trim();
}

/**
 * Parses a single line from a Telegram channel post.
 * Returns null for headers (e.g. "RANJEET TOSS LINE ™:"), empty lines, or non-result lines.
 */
export function parseTelegramTossLine(rawLine: string): ParsedTossResult | null {
  const trimmed = String(rawLine || "").trim();
  if (!trimmed) return null;

  // Ignore obvious header lines ending in ":" that do not declare a toss winner
  if (/:\s*$/.test(trimmed) && !/WON\s+THE\s+TOSS/i.test(trimmed)) {
    return null;
  }

  const cleanedLine = stripEmojisAndSymbols(trimmed);
  if (!cleanedLine) return null;

  const match = cleanedLine.match(TOSS_RESULT_REGEX);
  if (!match) return null;

  const winningTeam = match[1].replace(/^[\s'-]+|[\s'-]+$/g, "").trim();
  const normalizedTeam = normalizeTeamName(winningTeam);
  if (!normalizedTeam || normalizedTeam.length < 2) return null;

  const rawDecision = match[2] ? match[2].toUpperCase() : null;
  const decision: TossDecision =
    rawDecision === "BAT" || rawDecision === "BOWL" ? rawDecision : null;

  return {
    rawLine: trimmed,
    cleanedLine,
    winningTeam,
    normalizedTeam,
    decision,
  };
}

/**
 * Splits a multi-line Telegram post and parses every valid toss result line independently.
 */
export function parseTelegramTossPost(text: string): ParsedTossResult[] {
  const lines = String(text || "").split(/\r?\n/);
  const results: ParsedTossResult[] = [];

  for (const line of lines) {
    const parsed = parseTelegramTossLine(line);
    if (parsed) {
      results.push(parsed);
    }
  }

  return results;
}

function tokenMatch(a: string, b: string): boolean {
  if (!a || !b || a.length < 3 || b.length < 3) return false;
  const aTokens = a.split(" ");
  const bTokens = b.split(" ");
  // Check if all tokens of shorter name appear sequentially or as whole tokens in longer name
  const shorter = aTokens.length <= bTokens.length ? aTokens : bTokens;
  const longer = aTokens.length <= bTokens.length ? bTokens : aTokens;
  // Require women/men/u19 qualifiers not to mismatch
  if (shorter.includes("women") !== longer.includes("women")) return false;
  if (shorter.length === 1 && shorter[0].length < 4) return false;
  return shorter.every((tok) => longer.includes(tok));
}

/**
 * Matches a parsed winning team against currently open matches.
 * Safety rule: ONLY returns "matched" if it uniquely identifies one side (A or B)
 * in a single open match. Ambiguous matches return "ambiguous" for admin review.
 */
export function matchOpenContest(
  parsedTeam: string,
  candidates: OpenMatchCandidate[],
): ContestMatchOutcome {
  const needle = normalizeTeamName(parsedTeam);
  if (!needle) {
    return { status: "unmatched", reason: "Empty team name after normalization" };
  }

  const openMatches = candidates.filter((m) => m.status === "open");
  if (openMatches.length === 0) {
    return { status: "unmatched", reason: "No open matches currently available" };
  }

  const exactHits: Array<{ match: OpenMatchCandidate; side: "A" | "B"; matchedTeam: string }> = [];
  for (const m of openMatches) {
    const normA = normalizeTeamName(m.teamA);
    const normB = normalizeTeamName(m.teamB);
    const hitA = normA === needle;
    const hitB = normB === needle;
    if (hitA && hitB) {
      return {
        status: "ambiguous",
        reason: `Parsed team "${parsedTeam}" matched both teams in match #${m.id}`,
        candidateMatchIds: [m.id],
      };
    }
    if (hitA) exactHits.push({ match: m, side: "A", matchedTeam: m.teamA });
    else if (hitB) exactHits.push({ match: m, side: "B", matchedTeam: m.teamB });
  }

  if (exactHits.length === 1) {
    return { status: "matched", ...exactHits[0] };
  }
  if (exactHits.length > 1) {
    return {
      status: "ambiguous",
      reason: `Parsed team "${parsedTeam}" matched multiple open matches (${exactHits
        .map((h) => `#${h.match.id}`)
        .join(", ")})`,
      candidateMatchIds: Array.from(new Set(exactHits.map((h) => h.match.id))),
    };
  }

  // Secondary safe token-level match when exact normalized equality yields 0 hits
  const fuzzyHits: Array<{ match: OpenMatchCandidate; side: "A" | "B"; matchedTeam: string }> = [];
  for (const m of openMatches) {
    const normA = normalizeTeamName(m.teamA);
    const normB = normalizeTeamName(m.teamB);
    const hitA = tokenMatch(needle, normA);
    const hitB = tokenMatch(needle, normB);
    if (hitA && hitB) {
      return {
        status: "ambiguous",
        reason: `Parsed team "${parsedTeam}" ambiguously matched both teams in match #${m.id}`,
        candidateMatchIds: [m.id],
      };
    }
    if (hitA) fuzzyHits.push({ match: m, side: "A", matchedTeam: m.teamA });
    else if (hitB) fuzzyHits.push({ match: m, side: "B", matchedTeam: m.teamB });
  }

  if (fuzzyHits.length === 1) {
    return { status: "matched", ...fuzzyHits[0] };
  }
  if (fuzzyHits.length > 1) {
    return {
      status: "ambiguous",
      reason: `Parsed team "${parsedTeam}" ambiguously matched multiple open matches (${fuzzyHits
        .map((h) => `#${h.match.id}`)
        .join(", ")})`,
      candidateMatchIds: Array.from(new Set(fuzzyHits.map((h) => h.match.id))),
    };
  }

  return {
    status: "unmatched",
    reason: `No open match found for "${parsedTeam}"`,
  };
}
