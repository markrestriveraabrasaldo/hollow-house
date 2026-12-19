// One game code: one TV and up to four phones. Passes messages between them and keeps the latest
// message for each phone, so a phone that reconnects catches up at once.
import { DurableObject } from 'cloudflare:workers';

const NAMES = ['Dad', 'Mia', 'Leo', 'Mom'];
const TTL = 30 * 60 * 1000; // a game with no TV attached is kept this long

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // keepalive pings are answered without waking the game up
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }
  // ---- helpers
  sockets(role) { return this.ctx.getWebSockets().filter(ws => (ws.deserializeAttachment() || {}).role === role); }
  tv() { return this.sockets('tv')[0] || null; }
  taken() { return [...new Set(this.sockets('phone').map(ws => ws.deserializeAttachment().name))]; }
  send(ws, msg) { try { if (ws) ws.send(JSON.stringify(msg)); } catch (e) { /* closing */ } }
  async code() { return (await this.ctx.storage.get('code')) || ''; }

  // a free code: nobody has used it lately
  async claim() {
    const active = await this.ctx.storage.get('active');
    if (this.tv() || (active && Date.now() - active < TTL)) return false;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.put('active', Date.now());
    return true;
  }

  async fetch(request) {
    const code = (new URL(request.url).searchParams.get('code') || '').toUpperCase();
    if (code && !(await this.ctx.storage.get('code'))) await this.ctx.storage.put('code', code);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ role: null });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 64000) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const me = ws.deserializeAttachment() || {};
    const code = await this.code();

    if (m.t === 'host') {
      // a TV: a new one, or the same one after a reload
      for (const old of this.sockets('tv')) if (old !== ws) { this.send(old, { t: 'replaced' }); old.serializeAttachment({ role: null }); try { old.close(1000, 'replaced'); } catch (e) {} }
      ws.serializeAttachment({ role: 'tv' });
      await this.ctx.storage.put('active', Date.now());
      await this.ctx.storage.deleteAlarm();
      // the round in play and every move already saved for it, so a TV that reloaded carries on where it was
      const turn = await this.ctx.storage.get('turn'), plans = (await this.ctx.storage.get('plans')) || {};
      const moves = {}; if (turn && plans.round === turn.round) for (const [n, p] of Object.entries(plans.by || {})) moves[n] = p.plan;
      this.send(ws, { t: 'room', code, players: this.taken(), turn: turn || null, moves });
      for (const p of this.sockets('phone')) this.send(p, { t: 'hostback' });
      return;
    }

    if (m.t === 'peek') {
      const live = this.tv() || await this.ctx.storage.get('active');
      this.send(ws, live ? { t: 'names', code, taken: this.taken(), host: !!this.tv() } : { t: 'error', text: 'No game with that code. Check the TV.' });
      return;
    }

    if (m.t === 'join') {
      if (!(this.tv() || await this.ctx.storage.get('active'))) return this.send(ws, { t: 'error', text: 'No game with that code. Check the TV.' });
      if (!NAMES.includes(m.name) || typeof m.id !== 'string' || m.id.length > 64) return this.send(ws, { t: 'error', text: 'Pick a survivor.' });
      for (const other of this.sockets('phone')) {
        const a = other.deserializeAttachment();
        if (other === ws || a.name !== m.name) continue;
        if (a.id !== m.id) return this.send(ws, { t: 'error', text: m.name + ' is already taken. Pick someone else.' });
        // the same phone on a new connection: the old one steps aside
        this.send(other, { t: 'replaced' }); other.serializeAttachment({ role: null }); try { other.close(1000, 'replaced'); } catch (e) {}
      }
      ws.serializeAttachment({ role: 'phone', name: m.name, id: m.id });
      this.send(ws, { t: 'welcome', name: m.name, code, host: !!this.tv() });
      this.send(this.tv(), { t: 'joined', name: m.name, players: this.taken() });
      const last = (await this.ctx.storage.get('last')) || {};
      if (last['*']) this.send(ws, last['*']);
      if (last[m.name]) this.send(ws, last[m.name]);
      return;
    }

    if (m.t === 'send' && me.role === 'tv') {
      // TV to one phone or to all; the latest of each is kept for phones that reconnect
      // (keep: false is for passing news, like the menu's pause, that must not replace the saved round)
      if (m.keep !== false) {
        const last = m.to === '*' ? { '*': m.msg } : { ...((await this.ctx.storage.get('last')) || {}), [m.to]: m.msg };
        await this.ctx.storage.put('last', last);
      }
      // a new round: it is saved, and the moves of the round before are let go
      if (m.to === '*' && m.msg && m.msg.t === 'plan') {
        await this.ctx.storage.put('turn', { round: m.msg.round, state: m.msg.state });
        const plans = (await this.ctx.storage.get('plans')) || {};
        if (plans.round !== m.msg.round) await this.ctx.storage.put('plans', { round: m.msg.round, by: {} });
      }
      if (m.to === '*' && m.msg && m.msg.t === 'end') await this.ctx.storage.delete(['turn', 'plans']);
      for (const p of this.sockets('phone')) if (m.to === '*' || p.deserializeAttachment().name === m.to) this.send(p, m.msg);
      return;
    }

    if (m.t === 'kick' && me.role === 'tv') {
      for (const p of this.sockets('phone')) if (p.deserializeAttachment().name === m.name) { this.send(p, { t: 'kicked' }); p.serializeAttachment({ role: null }); }
      this.send(ws, { t: 'left', name: m.name, players: this.taken() });
      return;
    }

    if (m.t === 'move' && me.role === 'phone') {
      // a phone's move is saved before it is acknowledged, and a move sent twice counts once
      if (typeof m.id !== 'string' || m.id.length > 40) return;
      const turn = await this.ctx.storage.get('turn');
      if (!turn || turn.round !== m.round) return this.send(ws, { t: 'ack', id: m.id, ok: false, reason: 'stale' });
      const plans = (await this.ctx.storage.get('plans')) || {};
      const by = plans.round === m.round ? plans.by || {} : {};
      if (!by[me.name]) { by[me.name] = { id: m.id, plan: m.plan }; await this.ctx.storage.put('plans', { round: m.round, by }); }
      this.send(ws, { t: 'ack', id: m.id, ok: true });
      this.send(this.tv(), { t: 'from', name: me.name, msg: { t: 'plan', round: m.round, plan: by[me.name].plan } });
      return;
    }

    if (m.t === 'up' && me.role === 'phone') this.send(this.tv(), { t: 'from', name: me.name, msg: m.msg });
  }

  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }

  async gone(ws) {
    const a = ws.deserializeAttachment() || {};
    ws.serializeAttachment({ role: null });
    if (a.role === 'tv' && !this.tv()) {
      for (const p of this.sockets('phone')) this.send(p, { t: 'hostgone' });
      await this.ctx.storage.put('active', Date.now());
      await this.ctx.storage.setAlarm(Date.now() + TTL);
    }
    if (a.role === 'phone' && !this.taken().includes(a.name)) this.send(this.tv(), { t: 'left', name: a.name, players: this.taken() });
  }

  // nobody came back to this game: forget it
  async alarm() {
    const active = await this.ctx.storage.get('active');
    if (!this.tv() && (!active || Date.now() - active >= TTL)) await this.ctx.storage.deleteAll();
  }
}
