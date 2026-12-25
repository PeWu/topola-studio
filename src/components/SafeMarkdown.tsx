import type { ReactNode } from 'react';

const INLINE_TOKEN_RE =
  /\*\*\[([^\]]+)\]\((https:\/\/[^\s)]+)\)\*\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|(?<![\p{L}\p{N}_])__([^_\s](?:[^_]*[^_\s])?)__(?![\p{L}\p{N}_])|`([^`]+)`|\*([^*]+)\*|(?<![\p{L}\p{N}_])_([^_\s](?:[^_]*[^_\s])?)_(?![\p{L}\p{N}_])/gu;

/**
 * Renders inline Markdown subset (`**bold**`, `__bold__`, `*italic*`, `_italic_`,
 * `` `code` ``, `[text](https://...)`, `**[text](https://...)**`) purely as React elements — zero `dangerouslySetInnerHTML`.
 */
export function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = new RegExp(INLINE_TOKEN_RE.source, INLINE_TOKEN_RE.flags);
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] && match[2]) {
      nodes.push(
        <a
          key={key++}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:decoration-blue-700 dark:hover:text-blue-300"
        >
          <strong>{match[1]}</strong>
        </a>,
      );
    } else if (match[3] && match[4]) {
      nodes.push(
        <a
          key={key++}
          href={match[4]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:decoration-blue-700 dark:hover:text-blue-300"
        >
          {match[3]}
        </a>,
      );
    } else if (match[5] || match[6]) {
      nodes.push(
        <strong key={key++} className="font-semibold text-slate-900 dark:text-slate-100">
          {match[5] ?? match[6]}
        </strong>,
      );
    } else if (match[7]) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11.5px] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {match[7]}
        </code>,
      );
    } else if (match[8] || match[9]) {
      nodes.push(<em key={key++}>{match[8] ?? match[9]}</em>);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/** Strips supported inline Markdown syntax for plain-text contexts such as `title` tooltips. */
export function stripInlineMarkdown(text: string): string {
  return text.replace(
    INLINE_TOKEN_RE,
    (
      _match,
      boldLinkText?: string,
      _boldLinkUrl?: string,
      linkText?: string,
      _url?: string,
      boldStar?: string,
      boldUnder?: string,
      code?: string,
      italicStar?: string,
      italicUnder?: string,
    ) =>
      boldLinkText ?? linkText ?? boldStar ?? boldUnder ?? code ?? italicStar ?? italicUnder ?? '',
  );
}

/** Renders a single line/paragraph of inline Markdown without block wrappers. */
export function InlineMarkdown({ text }: { text: string }) {
  return <>{renderInlineMarkdown(text)}</>;
}

interface MarkdownListItem {
  text: string;
  indent: number;
  children: MarkdownListItem[];
}

function renderMarkdownList(items: MarkdownListItem[], depth: number, key?: number): ReactNode {
  const markerClass = depth === 0 ? 'list-disc' : depth === 1 ? 'list-[circle]' : 'list-[square]';
  const className =
    depth === 0
      ? `${markerClass} space-y-1.5 pl-4 text-[12.5px] leading-relaxed text-slate-700 dark:text-slate-200`
      : `mt-1 ${markerClass} space-y-1 pl-4`;
  return (
    <ul key={key} className={className}>
      {items.map((item, idx) => (
        <li key={idx}>
          {renderInlineMarkdown(item.text)}
          {item.children.length > 0 ? renderMarkdownList(item.children, depth + 1) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Safe, zero-dependency Markdown renderer supporting headings (`##`/`###`),
 * paragraphs, and nested bullet lists (`- ` / `* `).
 */
export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let paragraphLines: string[] = [];
  let listItems: MarkdownListItem[] = [];
  let listStack: MarkdownListItem[] = [];
  let blockKey = 0;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const text = paragraphLines.join(' ').trim();
    if (text) {
      blocks.push(
        <p
          key={blockKey++}
          className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-200"
        >
          {renderInlineMarkdown(text)}
        </p>,
      );
    }
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(renderMarkdownList(listItems, 0, blockKey++));
    listItems = [];
    listStack = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushParagraph();
      flushList();
      blocks.push(
        <h4
          key={blockKey++}
          className="pt-1 text-xs font-bold tracking-wide text-slate-800 uppercase dark:text-slate-100"
        >
          {renderInlineMarkdown(headingMatch[2]!)}
        </h4>,
      );
      continue;
    }

    const bulletMatch = /^([ \t]*)[-*]\s+(.+)$/.exec(rawLine);
    if (bulletMatch) {
      const text = bulletMatch[2]!.trim();
      if (text) {
        flushParagraph();
        const indent = bulletMatch[1]!.replace(/\t/g, '  ').length;
        const node: MarkdownListItem = { text, indent, children: [] };
        while (listStack.length > 0 && indent <= listStack[listStack.length - 1]!.indent) {
          listStack.pop();
        }
        if (listStack.length === 0) {
          listItems.push(node);
        } else {
          listStack[listStack.length - 1]!.children.push(node);
        }
        listStack.push(node);
        continue;
      }
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();

  return <div className="space-y-2.5">{blocks}</div>;
}
