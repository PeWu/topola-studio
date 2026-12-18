import { describe, expect, it } from 'vitest';
import { stripInlineMarkdown } from '../../components/SafeMarkdown.js';

describe('SafeMarkdown utilities', () => {
  it('strips inline markdown formatting cleanly for plain-text tooltips', () => {
    expect(
      stripInlineMarkdown('**Bold** and *italic* with `code` and [Link](https://example.org)'),
    ).toBe('Bold and italic with code and Link');
  });
});
