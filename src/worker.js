// Hollow House on Cloudflare. The Worker serves the pages, hands out game codes and routes each
// game's sockets to its own Durable Object. The TV runs the game; the server never decides the rules.
import QRCode from 'qrcode';
export { Room } from './room.js';

const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/; // no vowels, so no rude words
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/new' && request.method === 'POST') {
      for (let i = 0; i < 12; i++) {
        let code = ''; for (let k = 0; k < 4; k++) code += LETTERS[crypto.getRandomValues(new Uint8Array(1))[0] % LETTERS.length];
        if (await env.ROOMS.getByName(code).claim()) return json({ code }, 201);
      }
      return json({ error: 'try_again' }, 503);
    }

    if (url.pathname === '/ws') {
      const code = (url.searchParams.get('code') || '').toUpperCase();
      if (!CODE.test(code)) return new Response('Bad code', { status: 400 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.getByName(code).fetch(request);
    }

    if (url.pathname === '/qr') {
      const text = url.searchParams.get('text') || '';
      if (text.length > 300) return new Response(null, { status: 400 });
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#d6cfba', light: '#00000000' } });
      return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' } });
    }

    return env.ASSETS.fetch(request);
  },
};
