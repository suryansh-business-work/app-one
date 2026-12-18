/** Checks on code while it is written: what would break the page, with its line. The server makes the same checks. */

/** CSS that swallows what follows it: a brace, quotation mark or comment left open. */
export function cssProblem(css: string): string | null {
  const open: number[] = [];
  let line = 1;
  for (let i = 0; i < css.length; i += 1) {
    const c = css[i]!;
    if (c === '\n') line += 1;
    else if (c === '\\') i += 1;
    else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) return `Line ${line}: this comment never ends with */`;
      line += css.slice(i, end).split('\n').length - 1;
      i = end + 1;
    } else if (c === '"' || c === "'") {
      let at = i + 1;
      while (at < css.length && css[at] !== c && css[at] !== '\n') at += css[at] === '\\' ? 2 : 1;
      if (css[at] !== c) return `Line ${line}: a quotation mark is never closed`;
      line += css.slice(i, at).split('\n').length - 1;
      i = at;
    } else if (c === '{') open.push(line);
    else if (c === '}' && open.pop() === undefined) return `Line ${line}: there is a } without its {`;
  }
  const last = open.pop();
  return last === undefined ? null : `Line ${last}: the { opened here is never closed`;
}

/** HTML with a comment, script or style that never ends. */
export function htmlProblem(html: string): string | null {
  const next = /<!--|<(\/?)(script|style|noscript)\b[^>]*(>?)/gi;
  for (let c = next.exec(html); c; c = next.exec(html)) {
    const line = html.slice(0, c.index).split('\n').length;
    const name = c[2]?.toLowerCase();
    if (c[1] === '/') return `Line ${line}: </${name}> closes nothing`;
    if (name && !c[3]) return `Line ${line}: the tag <${name} never ends with >`;
    // What is inside is not HTML: the first end there is counts, whatever stands before it.
    const end = name ? new RegExp(`</${name}\\b[^>]*>`, 'gi') : /-->/g;
    end.lastIndex = next.lastIndex;
    if (!end.exec(html)) return name ? `Line ${line}: <${name}> is never closed` : `Line ${line}: this comment never ends with -->`;
    next.lastIndex = end.lastIndex;
  }
  return null;
}
