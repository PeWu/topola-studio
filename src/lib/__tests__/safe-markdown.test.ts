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

  it('renders nested sub-bullets as nested ul elements with indentation hierarchy', () => {
    const el = SafeMarkdown({
      content: [
        '- **Rich family context glyphs:**',
        '  - Solid and dashed union lines',
        '  - Birth-order **child glyphs**',
        '    - Deep note',
        '- Pedigree collapse',
        '\t- Tab-indented sub-item',
      ].join('\n'),
    }) as ReactElement<{
      children: ReactElement<{
        className: string;
        children: ReactElement<{ children: unknown[] }>[];
      }>[];
    }>;

    const blocks = el.props.children;
    expect(blocks).toHaveLength(1);
    const rootUl = blocks[0]!;
    expect(rootUl.type).toBe('ul');
    expect(rootUl.props.className).toContain('list-disc');
    expect(rootUl.props.children).toHaveLength(2);

    const firstLi = rootUl.props.children[0]!;
    const nestedUl = firstLi.props.children[1] as ReactElement<{
      className: string;
      children: ReactElement<{ children: unknown[] }>[];
    }>;
    expect(isValidElement(nestedUl)).toBe(true);
    expect(nestedUl.type).toBe('ul');
    expect(nestedUl.props.className).toContain('list-[circle]');
    expect(nestedUl.props.children).toHaveLength(2);

    const deepUl = nestedUl.props.children[1]!.props.children[1] as ReactElement<{
      className: string;
      children: ReactElement<{ children: unknown[] }>[];
    }>;
    expect(isValidElement(deepUl)).toBe(true);
    expect(deepUl.type).toBe('ul');
    expect(deepUl.props.className).toContain('list-[square]');
    expect(deepUl.props.children).toHaveLength(1);

    const secondLi = rootUl.props.children[1]!;
    const tabNestedUl = secondLi.props.children[1] as ReactElement<{
      className: string;
      children: ReactElement<{ children: unknown[] }>[];
    }>;
    expect(isValidElement(tabNestedUl)).toBe(true);
    expect(tabNestedUl.type).toBe('ul');
    expect(tabNestedUl.props.children).toHaveLength(1);
  });
});
