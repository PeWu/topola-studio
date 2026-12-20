import { isValidElement, type ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import {
  renderInlineMarkdown,
  SafeMarkdown,
  stripInlineMarkdown,
} from '../../components/SafeMarkdown.js';

describe('SafeMarkdown utilities', () => {
  it('strips inline markdown formatting cleanly for plain-text tooltips', () => {
    expect(
      stripInlineMarkdown('**Bold** and *italic* with `code` and [Link](https://example.org)'),
    ).toBe('Bold and italic with code and Link');
  });

  it('renders https links with noopener noreferrer and blocks unsafe link protocols', () => {
    const safeNodes = renderInlineMarkdown(
      'See **[Docs](https://example.org/a)** and [Home](https://example.org/b)',
    );
    const links = safeNodes.filter(
      (n): n is ReactElement<{ href?: string; rel?: string; target?: string }> =>
        isValidElement(n) && n.type === 'a',
    );
    expect(links).toHaveLength(2);
    expect(links[0]!.props.href).toBe('https://example.org/a');
    expect(links[0]!.props.rel).toBe('noopener noreferrer');
    expect(links[1]!.props.href).toBe('https://example.org/b');

    const unsafeNodes = renderInlineMarkdown(
      '[XSS](javascript:alert(1)) [HTTP](http://insecure.example) [Data](data:text/html,hi)',
    );
    const unsafeLinks = unsafeNodes.filter((n) => isValidElement(n) && n.type === 'a');
    expect(unsafeLinks).toHaveLength(0);
    expect(unsafeNodes.join('')).toContain('javascript:alert(1)');
  });

  it('parses headings, paragraphs, and bullet lists into React elements without raw HTML', () => {
    const el = SafeMarkdown({
      content: '## Heading\n\nIntro **bold** line\n\n- First item\n- Second `code`',
    }) as ReactElement<{ children: ReactElement[] }>;
    expect(el.type).toBe('div');
    const blocks = el.props.children;
    expect(blocks).toHaveLength(3);
    expect(blocks[0]!.type).toBe('h4');
    expect(blocks[1]!.type).toBe('p');
    expect(blocks[2]!.type).toBe('ul');
  });
});
