const chunkSize = 800;
export const diagnostic = /\b(?:\w*error\d*|exception|\w+Exception|warn(?:ing)?|fatal|panic|fail(?:ed|ure)?|traceback|caused by|segmentation fault|assertion failed)\b|^\s*(?:at |✗|✕|× |not ok )/i;
const outline = /^\s*(?:(?:(?:export|default|public|private|static|async|pub|abstract)\s+)*(?:class|interface|type|enum|function|def|fn|struct|impl|trait|func|module|namespace)\b|export\s+|(?:const|let)\s+\w+.*=>|#{1,6} |diff --git |@@ )/;
const jsonKey = /^ {0,2}"[^"\n]+"\s*:/;
// Separators that split one shell result into named parts, e.g. `=== tests`.
const heading = /^\s*(?:={2,}|-{3,})/;
// A table's column names say what its rows hold, so they show with a row
// instead of on their own. A `git log` commit header and a Git file header
// name the lines under them the same way, even when an earlier call showed
// them without those lines.
const tableRule = /^\|(?:\s*:?-+:?\s*\|)+$/;
const markdownHeading = /^(#{1,6}) \S/;
const commitLine = /^commit [0-9a-f]{7,40}\b/;
const commitHeader = /^(?:Merge|Author|AuthorDate|Commit|CommitDate|Date):/;
const statTotal = /^ \d+ files? changed\b/;

// Lines that report a failure, rather than mention one. Code that throws or
// handles errors rarely looks like this.
const failures = [
  // `error TS2345:`, `src/a.ts:3:1: error:`, `TypeError: …`, `npm error …`
  /^\s*(?:\S+:\d+(?::\d+)?:?\s+)?(?:fatal|panic|error|warning)(?:\s*\[?\w+\]?)?:|: (?:fatal )?error(?:\s+\w+)?: |^\s*(?:\w+\.)*\w*(?:Error|Exception): |^npm (?:error|ERR!)/,
  // Test runners: `FAILED`, `not ok 3`, `(fail) …`, `● … failed`
  /\b(?:ERROR|FATAL|PANIC|FAIL(?:ED|URE)?)\b(?!\s*[=(,])|^\s*(?:not ok |✗|✕|× |● |\(fail\) |Traceback )/,
  // Linters and logs: `3:1  error  …`, `[error]`, `level=error`, `12:00:01 error`
  /^\s*(?:\S+?:)?\d+:\d+:?\s+(?:error|warning)\b|[[(<](?:error|fatal|panic)[/\])>]|\blevel"?\s*[=:]\s*"?(?:error|fatal|panic)\b|\d{2}:\d{2}:\d{2}\S*\s+(?:error|fatal|panic)\b/i,
  /\bfailed(?::| with\b| after\b|$)|\bexit(?:ed with)? (?:code|status) [1-9]|\bsegmentation fault\b|\bassertion failed\b/i,
];
// Past this many diagnostic lines, "error" is what the text is about, as in
// source code, and no longer marks the line that matters. Lines that report a
// failure still bypass the budget, up to a count and a size.
const rareDiagnostics = 8;
const maxFailures = 100;
const maxFailureChars = 12_000;
// Records that differ only in their numbers are routine past this many.
const routineCount = 4;

// How many lines either side count toward what a line answers.
const reach = 6;

/**
 * Per line, how well it and the lines around it answer the query, from 0 to 1.
 * Words on few lines count most, so a term that every line contains picks none.
 */
function relevance(lines: readonly string[], query: string): number[] {
  const word = /[\p{L}\p{N}_]{3,}/gu;
  const asked = new Set(query.toLowerCase().match(word));
  const counts = new Map<string, number>();
  const matched = lines.map(line => {
    const found = new Set<string>();
    for (const [term] of line.toLowerCase().matchAll(word)) if (asked.has(term)) found.add(term);
    for (const term of found) counts.set(term, (counts.get(term) ?? 0) + 1);
    return found;
  });
  const weights = new Map(Array.from(counts, ([term, count]) => [term, Math.log((lines.length + 1) / (1 + count))]));
  // Slide over the lines, counting each nearby word once and a line's own words double.
  const near = new Map<string, number>();
  let around = 0, best = 0;
  const scores = matched.map((own, i) => {
    for (let j = i ? i + reach : 0; j <= i + reach; j++) for (const term of matched[j] ?? []) {
      const uses = near.get(term) ?? 0;
      if (!uses) around += weights.get(term)!;
      near.set(term, uses + 1);
    }
    for (const term of matched[i - reach - 1] ?? []) {
      const uses = near.get(term)! - 1;
      if (!uses) around -= weights.get(term)!;
      near.set(term, uses);
    }
    let score = around;
    for (const term of own) score += weights.get(term)!;
    best = Math.max(best, score);
    return score;
  });
  return best > 0 ? scores.map(score => Math.max(0, score / best)) : scores.fill(0);
}

/** `file` is the line index of the `diff --git` header over a hunk's line; -1 elsewhere. */
type Part = { text: string; line: number; priority: number; file: number };
type Chunk = { start: number; end: number; text: string; priority: number };

/** Per line, the column-names line of the pipe table it belongs to; -1 outside tables. */
function tableOf(lines: readonly string[]): number[] {
  const table = new Array<number>(lines.length).fill(-1);
  let names = -1;
  for (const [i, line] of lines.entries()) {
    const row = line.trim();
    if (!row.startsWith('|')) names = -1;
    else if (i && tableRule.test(row) && lines[i - 1]!.trimStart().startsWith('|')) names = i - 1;
    else if (names >= 0) {
      // The first row claims the structure over it: its title, when a heading is
      // the first nonblank line above the column names, and the blank lines between.
      if (table[names + 1] !== names) {
        let title = names - 1;
        while (title >= 0 && !lines[title]!.trim()) title--;
        table.fill(names, title >= 0 && markdownHeading.test(lines[title]!) ? title : names, names + 2);
      }
      table[i] = names;
    }
  }
  return table;
}

/** Whether line `i` is a table's structure: its title, column names, rule or the blanks between. */
function tableStructure(table: readonly number[], i: number): boolean {
  const names = table[i]!;
  return names >= 0 && i <= names + 1;
}

// Only oversized lines (e.g. minified JSON) need sub-line excerpts. Each
// fragment retains the original line number, even across multiple gaps.
// `query` ranks lines on this machine only. Without it, ranks are those the
// judge's excerpts are cut from.
function partsOf(
  lines: readonly string[],
  intent: string,
  seen: ReadonlySet<string>,
  table: readonly number[],
  query?: string,
): Part[] {
  const answers = query === undefined ? undefined : relevance(lines, query);
  let diagnostics = 0;
  if (answers) for (const line of new Set(lines)) {
    // Each fragment of a long line would bypass the budget, so each one counts.
    for (let at = 0; at < line.length && diagnostics <= rareDiagnostics; at += chunkSize) {
      if (diagnostic.test(line.slice(at, at + chunkSize))) diagnostics++;
    }
  }
  const themed = diagnostics > rareDiagnostics;
  let reported = 0, reportedChars = 0;
  const templates = answers ? lines.map(line => line.trim().replace(/\d+/g, '#')) : [];
  const routine = new Map<string, number>();
  for (const template of templates) routine.set(template, (routine.get(template) ?? 0) + 1);
  // Among mostly routine records, the odd one out is the news.
  const mostlyRoutine = templates.filter(t => t && routine.get(t)! > routineCount).length > lines.length / 2;
  const terms = [...new Set(intent.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu))].slice(-24);
  const unique = new Set<string>();
  const parts: Part[] = [];
  // Diffs and test logs start most records with the same characters. Protect
  // headers only when they are few enough to leave room for everything else.
  const sectioned = lines.filter(line => heading.test(line)).length <= 12;
  // Unified diff hunks: headers and changed lines rank above context. Lines
  // outside hunks (commit messages, prose around a quoted diff) keep normal rules.
  const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
  let oldLeft = 0, newLeft = 0;
  let diffMode = false;
  let opening = false;
  let file = -1;
  for (const [i, raw] of lines.entries()) {
    const repeat = unique.has(raw);
    const known = seen.has(raw);
    unique.add(raw);
    const head = sectioned && heading.test(raw);
    const hunkMatch = hunk.exec(raw);
    let diffHeader = false, changed = false, context = false;
    if (hunkMatch) {
      oldLeft = Number(hunkMatch[2] ?? 1);
      newLeft = Number(hunkMatch[4] ?? 1);
      diffHeader = true;
      diffMode = true;
    } else if (oldLeft > 0 || newLeft > 0) {
      const first = raw[0];
      if (first === ' ') { oldLeft--; newLeft--; context = true; }
      else if (first === '-') { oldLeft--; changed = true; }
      else if (first === '+') { newLeft--; changed = true; }
      else if (first === '\\') changed = true;
      else { oldLeft = 0; newLeft = 0; diffMode = false; }
      if (oldLeft <= 0 && newLeft <= 0) diffMode = false;
    }
    if (!hunkMatch && !changed && !context) {
      if (/^diff --git /.test(raw)) { diffHeader = true; diffMode = true; file = i; }
      else if (/^--- /.test(raw) && /^\+\+\+ /.test(lines[i + 1] ?? '')) { diffHeader = true; diffMode = true; }
      else if (/^\+\+\+ /.test(raw) && /^--- /.test(lines[i - 1] ?? '')) diffHeader = true;
      else if (diffMode && /^(?:index |new file mode |deleted file mode |similarity index |rename (?:from|to) |copy (?:from|to) |Binary files )/.test(raw)) diffHeader = true;
    }
    // The first nonblank line shows what a section holds, not just that it exists.
    const lead = opening && !head && !!raw.trim();
    if (head) opening = true;
    else if (lead) opening = false;
    // Structure names the lines under it; it is shown with them, not chosen alone.
    const structure = tableStructure(table, i);
    let start = 0;
    do {
      let end = Math.min(start + chunkSize, raw.length);
      if (end < raw.length && /[\uD800-\uDBFF]/.test(raw[end - 1]!)) end--;
      const value = raw.slice(start, end);
      const lower = value.toLowerCase();
      let priority = 0;
      const alarm = !repeat && diagnostic.test(value);
      const reports = alarm && themed && reported < maxFailures && reportedChars + value.length <= maxFailureChars &&
        failures.some(pattern => pattern.test(value));
      if (reports) {
        reported++;
        reportedChars += value.length;
      }
      if (reports || (alarm && !themed)) priority = 100;
      else if (structure) priority = 0;
      else if ((!repeat && head) || diffHeader) priority = 20;
      else if (changed) priority = 12;
      else if (!repeat && !known && value.trim()) {
        if (context) priority = terms.some(term => lower.includes(term)) ? 6 : 1;
        else {
          if (lead && !start) priority = 19;
          // A line of brackets says nothing by itself; it only fills a gap.
          else if (answers) {
            const common = routine.get(templates[i]!)! > routineCount;
            const match = Math.sqrt(answers[i]!);
            priority = !/[\p{L}\p{N}]/u.test(value) ? 0.5 : common ? 1 + 8 * match :
              mostlyRoutine ? 10 + 4 * match : 2 + 8 * match;
          }
          else if (terms.some(term => lower.includes(term))) priority = 6;
          else if (outline.test(value)) priority = 5;
          else if (jsonKey.test(value)) priority = 3;
          else priority = 1;
          if ((i === 0 && !start) || (i >= lines.length - 2 && end === raw.length)) priority += 4;
        }
      }
      // Many failures no longer bypass the budget, but they still lead ordinary lines.
      if (alarm && !context && !structure) priority = Math.max(priority, mostlyRoutine ? 14 : answers ? 8 : 0);
      parts.push({ text: value, line: i + 1, priority, file: hunkMatch || changed || context ? file : -1 });
      start = end;
    } while (start < raw.length);
  }
  return parts;
}

type Attachments = {
  /** Per line, the first and last line of the block that shows with it; -1 when it stands alone. */
  from: number[];
  to: number[];
  /** Per line, a `git log` commit's `--stat` total that shows with it; -1 when none. */
  tail: number[];
  /** Per line, the first part holding that line. */
  first: number[];
};

// What names a line, by line: a table's structure, a commit's header and
// subject. Each is shown with the lines it names, and only then, so it costs
// nothing when those lines are hidden.
function attachments(
  lines: readonly string[],
  parts: readonly Part[],
  table: readonly number[],
): Attachments {
  const count = lines.length;
  const from = new Array<number>(count).fill(-1);
  const to = new Array<number>(count).fill(-1);
  const tail = new Array<number>(count).fill(-1);
  const first = new Array<number>(count).fill(-1);
  for (const [i, part] of parts.entries()) if (first[part.line - 1]! < 0) first[part.line - 1] = i;
  // A table row brings its column names.
  for (let i = 0; i < count; i++) {
    const names = table[i]!;
    if (names < 0 || i <= names + 1) continue;
    let top = names;
    while (top > 0 && table[top - 1] === names) top--;
    from[i] = top;
    to[i] = names + 1;
  }
  // Any line of a commit brings its header, subject and stat total.
  for (let i = 0; i < count; i++) {
    if (!commitLine.test(lines[i]!)) continue;
    let subject = i + 1;
    while (subject < count && commitHeader.test(lines[subject]!)) subject++;
    while (subject < count && !lines[subject]!.trim()) subject++;
    if (subject >= count || commitLine.test(lines[subject]!) || heading.test(lines[subject]!)) continue;
    let end = subject;
    // A patch's `--- a/file` looks like a heading, but the commit goes on.
    const patch = (n: number) => parts[first[n]!]!.file >= 0 || /^\+\+\+ /.test(lines[n + 1] ?? '');
    while (end + 1 < count && !commitLine.test(lines[end + 1]!) && (!heading.test(lines[end + 1]!) || patch(end + 1))) end++;
    let stat = -1;
    for (let j = subject + 1; j <= end && stat < 0; j++) if (statTotal.test(lines[j]!)) stat = j;
    for (let j = i; j <= end; j++) {
      from[j] = i;
      to[j] = subject;
      tail[j] = stat;
    }
  }
  return { from, to, tail, first };
}

// Sample across the entire output, preferring informative chunks within
// each band. Keep source indices rather than searching for judge text later.
function sample(parts: Part[], query?: string): Chunk[] {
  const chunks: Chunk[] = [];
  for (let i = 0; i < parts.length;) {
    const start = i;
    const first = parts[i++]!;
    let text = first.text;
    let priority = first.priority;
    while (i < parts.length && parts[i]!.line !== parts[i - 1]!.line &&
      text.length + 1 + parts[i]!.text.length <= chunkSize) {
      const next = parts[i++]!;
      text += '\n' + next.text;
      priority = Math.max(priority, next.priority);
    }
    if (priority) chunks.push({ start, end: i, text, priority });
  }
  if (chunks.length <= 12) return chunks;
  // Break ties in repetitive logs by discounting repeated line templates.
  // Normalize only for selection; the scorer and renderer get verbatim text.
  const counts = new Map<string, number>();
  const templates = parts.map(p => p.text.trim().replace(/\d+/g, '#'));
  for (const key of templates) counts.set(key, (counts.get(key) ?? 0) + 1);
  const rarity = new Map<Chunk, number>();
  for (const c of chunks) {
    let weight = 0;
    for (let j = c.start; j < c.end; j++) {
      const key = templates[j]!;
      if (key && parts[j]!.priority) weight += 1 / counts.get(key)!;
    }
    rarity.set(c, weight);
  }
  const selected = Array.from({ length: 12 }, (_, i) => {
    const from = Math.floor(i * chunks.length / 12);
    const to = Math.floor((i + 1) * chunks.length / 12);
    return chunks.slice(from, to).reduce((best, c) => c.priority > best.priority ||
      (c.priority === best.priority && rarity.get(c)! > rarity.get(best)!) ? c : best);
  });
  // Offline challenger: reserve up to half of the slots for query clusters.
  if (query) {
    const terms = [...new Set(query.toLowerCase().match(/[a-z0-9]{4,}/g))].slice(-24);
    const matches = chunks.map(c => {
      const text = c.text.toLowerCase();
      return terms.filter(term => text.includes(term));
    });
    const df = new Map<string, number>();
    for (const row of matches) for (const term of row) df.set(term, (df.get(term) ?? 0) + 1);
    const ranked = chunks.map((c, i) => ({ c, score: matches[i]!.reduce((sum, t) =>
      sum + Math.log((chunks.length + 1) / (1 + df.get(t)!)), 0) }));
    const picks = new Set<Chunk>();
    for (const { c, score } of ranked.slice().sort((a,b) => b.score - a.score).slice(0, 6)) {
      if (score > 0 && picks.size < 12) picks.add(c);
    }
    for (const { c } of ranked.filter(r => selected.includes(r.c)).sort((a,b) =>
      b.score - a.score || b.c.priority - a.c.priority || rarity.get(b.c)! - rarity.get(a.c)!)) {
      if (picks.size < 12) picks.add(c);
    }
    selected.splice(0, selected.length, ...Array.from(picks).sort((a,b) => a.start - b.start));
  }
  // Spend duplicate slots on distinct windows before sending boilerplate twice.
  const signature = (c: Chunk) => templates.slice(c.start, c.end).join('\n');
  const used = new Set<string>();
  const distinct = selected.filter(c => {
    const key = signature(c);
    if (used.has(key)) return false;
    used.add(key);
    return true;
  });
  if (distinct.length === 12) return selected;
  for (const c of chunks.slice().sort((a,b) => b.priority - a.priority || rarity.get(b)! - rarity.get(a)!)) {
    const key = signature(c);
    if (used.has(key)) continue;
    distinct.push(c);
    used.add(key);
    if (distinct.length === 12) break;
  }
  for (const c of selected) {
    if (distinct.length === 12) break;
    if (!distinct.includes(c)) distinct.push(c);
  }
  return distinct.sort((a,b) => a.start - b.start);
}

export function plan(text: string, intent: string, seen: ReadonlySet<string>, queryWindows = false, query?: string): {
  items: string[];
  render: (id: string, scores?: number[], reserve?: boolean | 'overflow') => string;
} {
  if (text.length <= 2400) return { items: [], render: () => text };
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const table = tableOf(lines);
  const parts = partsOf(lines, intent, seen, table, query);
  const named = attachments(lines, parts, table);
  const count = parts.at(-1)?.line ?? 0;
  const chunks = sample(parts, queryWindows ? intent : undefined);
  // Split the output into equal regions, about one per 400 characters of target.
  // Each gets a share below, so the end of a long result cannot disappear.
  const target = Math.min(12000, text.length * 0.4);
  const regions = Math.max(2, Math.min(12, Math.round(target / 400)));
  const region: number[] = [];
  const depth: number[] = [];
  let offset = 0;
  for (const [i, part] of parts.entries()) {
    region.push(Math.min(regions - 1, Math.floor(offset * regions / text.length)));
    depth.push(i > 0 && region[i] === region[i - 1] ? depth[i - 1]! + 1 : 0);
    offset += part.text.length + 1;
  }
  return {
    items: chunks.map(c => c.text),
    render: function render(id: string, scores?: number[], reserve: boolean | 'overflow' = queryWindows): string {
      // A marker costs as much as a line of text, so shorter results get fewer.
      // Lines that stand out, such as a diff's changes, may still open their own.
      const fewGaps = query === undefined ? 24 : Math.max(3, Math.min(24, Math.round(target / 600)));
      const suffix = ` of ${count} line${count === 1 ? '' : 's'}`;
      const marker = (start: number, end: number) =>
        `[spotlight_read id=${id} start=${start} end=${end}${suffix}]`;
      const ranks = parts.map(p => p.priority);
      chunks.forEach(({ start, end }, index) => {
        const score = scores?.[index] ?? 0;
        if (score > 0 && score <= 1) {
          for (let i = start; i < end; i++) if (ranks[i]) ranks[i] = ranks[i]! + score * 10;
        }
      });
      // Prioritize two strong windows. Only the overflow strategy precedes
      // diagnostics, which always bypass both limits below.
      if (reserve && scores?.length === chunks.length) {
        const best = chunks.map((chunk, i) => ({ chunk, score: scores[i]! }))
          .filter(x => x.score >= 0.5 && x.score <= 1)
          .sort((a, b) => b.score - a.score).slice(0, 2);
        for (const [position, { chunk }] of best.entries()) {
          for (let i = chunk.start; i < chunk.end; i++) {
            if (reserve === 'overflow') ranks[i] = 200 - position;
            else if (parts[i]!.priority !== 100) ranks[i] = 90 - position;
          }
        }
      }
      // Equal ranks alternate between regions instead of filling from the top.
      const order = parts.map((_, i) => i).filter(i => ranks[i])
        .sort((a, b) => ranks[b]! - ranks[a]! || depth[a]! - depth[b]! || a - b);
      // Strong signals and lines the judge scored at least 0.5 go first. Then each
      // region gets its best lines from 40% of the target; rank decides the rest.
      const seeds: number[] = [];
      const strong: number[] = [];
      const reserved: number[] = [];
      const rest: number[] = [];
      const used = new Array<number>(regions).fill(0);
      // Local ranking follows words, which can all sit in one place. First give
      // each quarter one unbroken excerpt around its best line, from 45% of the target.
      const quarters = new Set<number>();
      for (const i of query === undefined ? [] : order) {
        const quarter = Math.floor(region[i]! * 4 / regions);
        if (quarters.has(quarter)) continue;
        quarters.add(quarter);
        let left = 0.45 * target / 4;
        for (let before = i, after = i + 1; left > 0 && (before >= 0 || after < parts.length);) {
          if (before >= 0) {
            seeds.push(before);
            left -= parts[before--]!.text.length + 1;
          }
          if (left > 0 && after < parts.length) {
            seeds.push(after);
            left -= parts[after++]!.text.length + 1;
          }
        }
      }
      for (const i of order) {
        const r = region[i]!;
        (ranks[i]! >= 15 || ranks[i]! - parts[i]!.priority >= 5 ? strong :
          used[r]! < 0.4 * target / regions ? reserved : rest).push(i);
        used[r]! += parts[i]!.text.length + 1;
      }
      const keep = new Set<number>();
      // Charge for splitting a gap, refund for joining two excerpts. The line-count
      // suffix is informational and does not shrink the excerpt budget.
      const gap = `[spotlight_read id=${id} start=${count} end=${count}]`.length + 1;
      let gaps = 1;
      let budget = target - gap;
      // The outcome is often the last line, and section starts say what is there.
      const last = parts.findLastIndex((part, i) => ranks[i]! > 0 && !!part.text.trim());
      const queue = query === undefined ? [...strong, ...reserved, ...rest] :
        [last, ...strong.filter(i => parts[i]!.priority >= 15), ...seeds, ...strong, ...reserved, ...rest].filter(i => i >= 0);
      // A gap inside a line that already shows part of it is hidden by the cut
      // note on that line, not by a marker, so it is charged against that note.
      const cutNote = (line: number, hidden: number) =>
        ` …[+${hidden.toLocaleString('en-US')} chars: line ${line}; spotlight_read id=${id} start=${line} end=${line}]`.length;
      // Show a gap whose text is no longer than the marker that would hide it.
      const mergeTinyGaps = () => {
        for (let i = 0; i < parts.length;) {
          if (keep.has(i)) { i++; continue; }
          const from = i;
          let hidden = -1;
          while (i < parts.length && !keep.has(i)) hidden += parts[i++]!.text.length + 1;
          const line = parts[from]!.line;
          const cut = line === parts[i - 1]!.line && from > 0 && keep.has(from - 1) && parts[from - 1]!.line === line;
          if (hidden > (cut ? cutNote(line, Math.max(hidden, 0)) : marker(line, parts[i - 1]!.line).length)) continue;
          for (let j = from; j < i; j++) keep.add(j);
          gaps--;
          budget += Math.max(0, gap - hidden - 1);
        }
      };
      // Merging tiny gaps frees gap slots and budget, which a second pass spends.
      for (let pass = 0; pass < 2; pass++) {
        for (const i of queue) {
          if (keep.has(i)) continue;
          const left = i > 0 && !keep.has(i - 1);
          const right = i + 1 < parts.length && !keep.has(i + 1);
          const delta = Number(left) + Number(right) - 1;
          const cost = parts[i]!.text.length + 1 + delta * gap;
          // Prefer extending excerpts to paying for dozens of isolated markers.
          if ((cost > budget || (delta > 0 && gaps >= (ranks[i]! < 12 ? fewGaps : 24) && ranks[i]! < 89)) && parts[i]!.priority !== 100) continue;
          keep.add(i);
          gaps += delta;
          budget -= cost;
        }
        mergeTinyGaps();
      }
      // Spend what is left on the lines around excerpts, best first: the lines
      // next to a useful one are worth more than another marker. Repeated and
      // already shown lines are not. A line without words only joins two others.
      const worth = (i: number) => keep.has(i) || !!ranks[i];
      let edges = query === undefined ? [] : [...keep].flatMap(i => [i - 1, i + 1]);
      while (edges.length && budget > 0) {
        const grown: number[] = [];
        const open = [...new Set(edges)].filter(i => i >= 0 && i < parts.length && !keep.has(i) &&
          (ranks[i] || (!/[\p{L}\p{N}]/u.test(parts[i]!.text) && worth(i - 1) && worth(i + 1))));
        for (const i of open.sort((a, b) => ranks[b]! - ranks[a]! || a - b)) {
          const delta = Number(i > 0 && !keep.has(i - 1)) + Number(i + 1 < parts.length && !keep.has(i + 1)) - 1;
          const cost = parts[i]!.text.length + 1 + delta * gap;
          if (cost > budget) continue;
          keep.add(i);
          gaps += delta;
          budget -= cost;
          grown.push(i - 1, i + 1);
        }
        edges = grown;
      }
      mergeTinyGaps();
      // Show what names a kept line, charged to it: a table's column names, a
      // commit's header and subject, the file a diff's line belongs to.
      const span = (from: number, to: number): number[] => {
        const start = named.first[from]!;
        if (start < 0) return [];
        const end = to + 1 < named.first.length ? named.first[to + 1]! : parts.length;
        const stop = end < 0 ? parts.length : end;
        return Array.from({ length: Math.max(0, stop - start) }, (_, k) => start + k);
      };
      for (const i of [...keep].sort((a, b) => a - b)) {
        const line = parts[i]!.line - 1;
        const from = named.from[line]!;
        const file = parts[i]!.file;
        const names = file < 0 ? [] : span(file, file);
        if (from >= 0) names.push(...span(from, named.to[line]!), named.tail[line]!);
        for (const j of names) {
          if (j < 0 || keep.has(j)) continue;
          const left = j > 0 && !keep.has(j - 1);
          const right = j + 1 < parts.length && !keep.has(j + 1);
          const delta = Number(left) + Number(right) - 1;
          keep.add(j);
          gaps += delta;
          budget -= parts[j]!.text.length + 1 + delta * gap;
        }
      }
      mergeTinyGaps();
      const output: string[] = [];
      let suffixCount = 0;
      // One recovery note per cut line: a long line cut in a dozen places names
      // the id once, and every later cut on it stays a plain line note.
      const namedLines = new Set<number>();
      for (let i = 0; i < parts.length;) {
        if (keep.has(i)) {
          const first = parts[i++]!;
          let excerpt = first.text;
          while (keep.has(i) && parts[i]!.line === first.line) excerpt += parts[i++]!.text;
          // A cut inside a line names what it hid by line and carries the recovery id,
          // so the line can still be read whole; a marker would claim a range.
          if (i < parts.length && parts[i]!.line === first.line && !keep.has(i)) {
            let hidden = 0;
            while (i < parts.length && parts[i]!.line === first.line && !keep.has(i)) hidden += parts[i++]!.text.length;
            const raw = lines[first.line - 1] ?? '';
            const path = raw.lastIndexOf('/');
            // A Git header's path is what the call asks for, so keep it whole.
            const tail = /^(?:diff --git |(?:rename|copy) (?:from|to) |--- |\+\+\+ )/.test(raw) &&
              path >= excerpt.length ? raw.slice(path) : '';
            const note = namedLines.has(first.line) ? '' :
              `; spotlight_read id=${id} start=${first.line} end=${first.line}`;
            namedLines.add(first.line);
            excerpt += ` …[+${hidden.toLocaleString('en-US')} chars: line ${first.line}${note}]` + tail;
          }
          output.push(excerpt);
        } else {
          const start = parts[i++]!.line;
          while (i < parts.length && !keep.has(i)) i++;
          output.push(marker(start, parts[i - 1]!.line));
          suffixCount++;
        }
      }
      const result = output.join('\n');
      // Never spend more than 1,800 extra characters on ranked windows. The
      // line-count suffix is informational and does not count toward the cap.
      // Diagnostics can independently exceed the nominal cap in either pass.
      const length = result.length - suffixCount * suffix.length;
      if (reserve === 'overflow' && length > Math.min(12000, text.length * 0.4) + 1800) {
        return render(id, scores, true);
      }
      return result.length < text.length * 0.85 ? result : text;
    },
  };
}
