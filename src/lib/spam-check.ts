/**
 * A quick spam-risk check for a campaign email while it is written. Fixed rules only (a word list and a
 * few counts), the same kind spam filters weigh. It only warns: it never stops a campaign from starting.
 */

// Words and phrases spam filters often score. Matched as whole words, case ignored.
const RISKY_PHRASES = [
  "100%",
  "act now",
  "apply now",
  "as seen on",
  "best price",
  "buy now",
  "call now",
  "cash",
  "cheap",
  "click below",
  "click here",
  "congratulations",
  "dear friend",
  "discount",
  "don't delete",
  "double your",
  "earn money",
  "extra income",
  "fast cash",
  "free",
  "get paid",
  "guarantee",
  "guaranteed",
  "increase sales",
  "increase traffic",
  "limited time",
  "lowest price",
  "make money",
  "million",
  "miracle",
  "no cost",
  "no obligation",
  "no risk",
  "offer expires",
  "once in a lifetime",
  "order now",
  "promise",
  "risk-free",
  "risk free",
  "special offer",
  "this isn't spam",
  "urgent",
  "winner",
  "work from home",
  "you have been selected",
  "$$$",
];

export type SpamIssue = { text: string; points: number };

export type SpamResult = {
  /** 0 is clean; 3 or more is worth a look; 6 or more is risky. */
  score: number;
  level: "good" | "some" | "risky";
  /** The risky words found, each once, as written in the list. */
  words: string[];
  issues: SpamIssue[];
};

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PHRASE_PATTERNS = RISKY_PHRASES.map((p) => {
  // Word edges only where the phrase starts or ends with a letter ("$$$" and "100%" have none).
  const start = /^\w/.test(p) ? "\\b" : "";
  const end = /\w$/.test(p) ? "\\b" : "";
  return { phrase: p, re: new RegExp(`${start}${escapeRegExp(p)}${end}`, "i") };
});

/** Plain words of an email: HTML tags and {{fields}} taken out. */
function plain(text: string, html: boolean): string {
  const noTags = html ? text.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ") : text;
  return noTags.replace(/\{\{[^}]*\}\}/g, " ");
}

export function spamCheck({
  subject,
  body,
  html,
  followUps = [],
}: {
  subject: string;
  body: string;
  html: boolean;
  followUps?: string[];
}): SpamResult {
  const subjectText = plain(subject, false);
  const bodyText = plain(body, html);
  const all = [subjectText, bodyText, ...followUps.map((f) => plain(f, false))].join("\n");
  const issues: SpamIssue[] = [];

  const words = PHRASE_PATTERNS.filter(({ re }) => re.test(all)).map(({ phrase }) => phrase);
  if (words.length) {
    issues.push({
      text: `${words.length} word${words.length === 1 ? "" : "s"} spam filters often flag: ${words.map((w) => `“${w}”`).join(", ")}.`,
      points: words.length * 2,
    });
  }
  const inSubject = PHRASE_PATTERNS.filter(({ re }) => re.test(subjectText)).length;
  if (inSubject) issues.push({ text: "The subject has a flagged word: it weighs more there.", points: 2 });

  // Short acronyms (CEO, VAPT, HTML) are fine; whole words in capitals read as shouting.
  const shouting = all.match(/\b[A-Z]{5,}\b/g) ?? [];
  if (shouting.length >= 2) {
    issues.push({ text: `${shouting.length} words in CAPITALS (e.g. “${shouting[0]}”). Write them normally.`, points: 2 });
  }
  const bangs = (all.match(/!/g) ?? []).length;
  if (subjectText.includes("!")) issues.push({ text: "An exclamation mark in the subject.", points: 2 });
  else if (bangs > 2) issues.push({ text: `${bangs} exclamation marks. One is plenty.`, points: 1 });

  const links = (html ? body.match(/<a\s/gi) ?? [] : []).length + (all.match(/https?:\/\/|www\./gi) ?? []).length;
  if (links > 2) issues.push({ text: `${links} links. Cold emails with one link (or none) land best.`, points: 2 });
  else if (links > 0 && subjectText.match(/https?:\/\/|www\./i)) {
    issues.push({ text: "A link in the subject.", points: 2 });
  }
  const images = html ? (body.match(/<img\s/gi) ?? []).length : 0;
  if (images) issues.push({ text: `${images} image${images === 1 ? "" : "s"}. A first email without images looks more personal.`, points: 2 });

  if (/[$€£]|%/.test(subjectText)) issues.push({ text: "Money or % signs in the subject.", points: 1 });
  if (subject.trim().length > 60) issues.push({ text: "A long subject (over 60 characters). Short ones get opened more.", points: 1 });
  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
  if (wordCount > 200) issues.push({ text: `${wordCount} words. Cold emails under 150 words get more replies.`, points: 1 });

  const score = issues.reduce((n, i) => n + i.points, 0);
  return { score, level: score >= 6 ? "risky" : score >= 3 ? "some" : "good", words, issues };
}
