import { describe, it, expect, vi } from 'vitest';
import { GedcomDataSource } from '@oaksjs/datasource';
import { localMediaOnly } from '../local-media.js';

describe('local file portrait policy', () => {
  it('keeps GEDZIP companions and skips linked portraits including aliases', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('external', { headers: { 'Content-Type': 'image/jpeg' } }),
    );
    const ds = new GedcomDataSource({
      id: 'A',
      label: 'A',
      fetchImpl,
      gedcomText:
        '0 HEAD\n0 @I1@ INDI\n1 NAME Test /Person/\n1 OBJE @O1@\n1 OBJE @O2@\n0 @O1@ OBJE\n1 FILE https://example.org/photo.jpg\n0 @O2@ OBJE\n1 FILE media/local.jpg\n0 TRLR',
      mediaFiles: new Map([
        ['media/local.jpg', { mimeType: 'image/jpeg', bytes: new Uint8Array([42]) }],
      ]),
    });
    const privateView = localMediaOnly(ds);
    for (const name of ['O1', 'https://example.org/photo.jpg', 'missing'])
      expect(await privateView.getMedia(name)).toBeNull();
    for (const name of ['O2', 'media/local.jpg', 'local.jpg'])
      expect(new Uint8Array((await privateView.getMedia(name))!.data)[0]).toBe(42);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await ds.getMedia('O1')).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
