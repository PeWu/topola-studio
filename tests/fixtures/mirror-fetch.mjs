// Preloaded only in the CLI test subprocess. Never contact a real registry.
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';

const { plugins, failure, card, icon } = JSON.parse(process.env.FIXTURE);
const rename = fs.rename;
const writeFile = fs.writeFile;
fs.rename = async (src, dest) => {
  if (failure === 'promotion' && src.endsWith('/snapshot')) throw Error('promotion');
  return rename(src, dest);
};
fs.writeFile = async (dest, ...args) => {
  if (failure === 'write' && dest.endsWith('/registry.json')) throw Error('write');
  return writeFile(dest, ...args);
};
syncBuiltinESMExports();

globalThis.fetch = async (url) => {
  console.log('GET', url);
  const file = new URL(url).pathname.split('/').pop();
  if (file.endsWith('.json')) return Response.json({ plugins });
  if (file === 'bundle.js') return new Response('bundle');
  if (file.endsWith('.png')) {
    return new Response(Buffer.from(file.startsWith('icon') ? icon : card, 'base64'), {
      headers: { 'content-type': 'image/png' },
    });
  }
  return new Response(null, { status: 404 });
};
