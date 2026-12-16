// Optional in-memory private matches. No dependencies; loopback only by default.
// node high-dive-room.mjs  [bind-address]  [port]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID, randomInt } from 'node:crypto';

const game    = readFileSync(new URL('high-dive.html', import.meta.url));
const address = process.argv[2] || '127.0.0.1';
const port    = Number(process.argv[3] || 8787);
const rooms   = new Map();

function expire() {
  for (const [id, room] of rooms) {
    room.players = room.players.filter(p => Date.now() - p.seen < 90000);
    if (!room.players.length) rooms.delete(id);
  }
}
setInterval(expire, 15000).unref();

function state({id, stage, chat, playing, players}) {
  return {id, stage, chat, playing, players:players.map(({name, ready, score}) => ({name, ready, score}))};
}

function play({action, id, token, name, message, points}) {
  expire();
  if (action === 'list') {
    return [...rooms.values()].filter(r => !r.playing && r.players.length < 8)
      .map(r => ({id:r.id, name:r.players[0].name, count:r.players.length}));
  }
  if (action === 'create' || action === 'join') {
    if (action === 'create') {
      if (rooms.size >= 32) throw Error();
      do { id = String(randomInt(1000,10000)); } while (rooms.has(id));
      rooms.set(id, {id, players:[], stage:randomInt(7), chat:[], playing:false});
    }
    const room = rooms.get(id);
    if (!room || room.playing || room.players.length >= 8) throw Error();
    const key = randomUUID();
    name = String(name || 'Diver').trim().slice(0,12) || 'Diver';
    room.players.push({name, token:key, seen:Date.now(), score:null, ready:false});
    return {token:key, r:state(room)};
  }
  const room = [...rooms.values()].find(r => r.players.some(p => p.token === token));
  if (!room) throw Error();
  const p = room.players.find(player => player.token === token);
  p.seen  = Date.now();
  if (action === 'leave') {
    room.players = room.players.filter(q => q !== p);
    if (!room.players.length) rooms.delete(room.id);
    return {};
  }
  if (action === 'say' && typeof message === 'string' && message.trim()) {
    room.chat.push(p.name + '：' + message.trim().slice(0,40));
    if (room.chat.length > 4) room.chat.shift();
  }
  if (action === 'ready' && !room.playing) {
    p.ready = !p.ready;
    room.playing = room.players.length >= 2 && room.players.every(q => q.ready);
  }
  if (action === 'score' && room.playing && p.score === null && Number.isFinite(points) &&
      points >= 0 && points <= [48,63,72,78,84,90,105][room.stage]) p.score = points;
  return state(room);
}
createServer(async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (req.method === 'GET' && ['/', '/high-dive.html'].includes(req.url)) {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(game);
  }
  if (req.method !== 'POST' || req.url !== '/match' ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers.origin !== 'http://' + req.headers.host) return res.writeHead(404).end();
  try {
    let payload = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      payload += chunk;
      if (payload.length > 1024) throw Error();
    }
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.end(JSON.stringify(play(JSON.parse(payload))));
  } catch {
    res.writeHead(400).end();
  }
}).listen(port,address,() => console.log('High Dive: http://' + address + ':' + port));
