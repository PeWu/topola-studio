import type { GedcomData } from '@oaksjs/plugin/types';
import type { DataSource } from '@oaksjs/shell';

type LocalSource = DataSource & { getBundledMedia?: DataSource['getMedia'] };

/** Consent belongs to this activation only, never to the saved file or its share URL. */
export function localMediaOnly(source: LocalSource): DataSource {
  let index: Promise<Record<string, string>> | undefined;
  const read: DataSource['getMedia'] = async (id, options) => {
    if (source.getBundledMedia) return source.getBundledMedia(id, options);
    // @oaksjs/datasource 0.2.6: mediaIndex only contains resolved archive entries.
    // Never pass an unknown ID to getMedia, which can fall back to a linked URL.
    index ??= source.getAll().then((result) => (result.data as GedcomData).mediaIndex ?? {});
    const paths = await index;
    options?.signal?.throwIfAborted();
    const normalized = id.replace(/\\/g, '/').toLowerCase();
    const key = [id, normalized, normalized.split('/').pop()!].find((k) => Object.hasOwn(paths, k));
    return key ? source.getMedia(paths[key]!, options) : null;
  };
  return new Proxy(source, {
    get(target, property) {
      if (property === 'getMedia') return read;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
