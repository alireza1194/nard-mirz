import { initial, legalMoves, pip } from './engine.js';
import { drawBoard, hitPoint, loadMaterials } from './board.js';
import { TableDice } from './dice3d.js';
import { callRpc } from './transport.js';
import { W as BOARD_WIDTH, H as BOARD_HEIGHT } from './geometry.js';
const $ = (id) => document.getElementById(id),
  fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const icons = {
  sound:
    '<path d="m11 4-6 5H2v6h3l6 5V4Z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  muted: '<path d="m11 4-6 5H2v6h3l6 5V4Z"/><path d="m16 9 6 6m0-6-6 6"/>',
  settings:
    '<path d="m9 3-.7 2.4-2.4 1-2.2-.5-1.5 2.6 1.6 1.9v2.8l-1.6 1.9 1.5 2.6 2.4-.5 2.2 1L9 21h3l.8-2.5 2.3-1 2.3.5 1.5-2.6-1.6-1.9v-2.8l1.6-1.9L17.4 6l-2.3.5-2.3-1L12 3Z"/><circle cx="10.5" cy="12" r="3"/>',
  undo: '<path d="m9 6-5 5 5 5M4 11h10a5 5 0 0 1 0 10"/>',
  full: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/>',
};
function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    icons[name] +
    '</svg>'
  );
}
let token;
try {
  token = localStorage.getItem('nard-token');
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem('nard-token', token);
  }
} catch {
  token = crypto.randomUUID();
}
let s = {
    ...initial(),
    status: 'idle',
    players: [null, null],
    time: [600000, 600000],
    minutes: 10,
    you: -1,
    round: 1,
  },
  code = '',
  selected = -1,
  theme = 'walnut',
  sound = true,
  busy = false,
  lobbyMode = 'create',
  receivedAt = Date.now(),
  winShown = false,
  lastVersion = -1,
  rolling = false,
  polling = false,
  networkDown = false,
  toastTimer;
try {
  theme = localStorage.getItem('nard-theme') || theme;
  sound = localStorage.getItem('nard-sound') !== 'false';
  $('playerName').value = (localStorage.getItem('nard-name') || '')
    .replaceAll('آزمایش', '')
    .trim();
} catch {}
let hints = true;
try {
  hints = localStorage.getItem('nard-hints') !== 'false';
} catch {}
$('boardWrap').style.aspectRatio = BOARD_WIDTH + ' / ' + BOARD_HEIGHT;
const tableDice = new TableDice($('boardWrap'));
loadMaterials(() => paint());
let audio;
function audioStart() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch {}
}
function play(kind) {
  if (!sound) return;
  audioStart();
  if (!audio) return;
  const t = audio.currentTime;
  if (kind === 'roll') {
    for (let i = 0; i < 10; i++)
      tone(t + i * 0.055, 90 + Math.random() * 200, 0.04, 0.06, 'triangle');
  } else if (kind === 'move') {
    tone(t, 180, 0.06, 0.11, 'triangle');
    tone(t + 0.015, 580, 0.04, 0.035, 'sine');
  } else if (kind === 'turn') {
    tone(t, 510, 0.15, 0.04, 'sine');
    tone(t + 0.12, 640, 0.18, 0.03, 'sine');
  } else
    for (let i = 0; i < 4; i++)
      tone(t + i * 0.18, [523, 659, 784, 1046][i], 0.28, 0.05, 'sine');
}
function tone(t, hz, duration, volume, type) {
  const o = audio.createOscillator(),
    g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(hz, t);
  o.frequency.exponentialRampToValueAtTime(hz * 0.6, t + duration);
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  o.connect(g);
  g.connect(audio.destination);
  o.start(t);
  o.stop(t + duration);
}
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4000);
}
async function request(path, data) {
  const [route, query = ''] = path.split('?');
  const payload = data || Object.fromEntries(new URLSearchParams(query));
  let requestId = crypto.randomUUID();
  if (route === 'create') {
    const fingerprint = JSON.stringify(payload);
    try {
      const pending = JSON.parse(
        localStorage.getItem('nard-create-request') || 'null',
      );
      if (pending?.fingerprint === fingerprint) requestId = pending.requestId;
      else
        localStorage.setItem(
          'nard-create-request',
          JSON.stringify({ fingerprint, requestId }),
        );
    } catch {}
  }
  const next = await callRpc({ route, payload, token, requestId });
  if (route === 'create') {
    try {
      localStorage.removeItem('nard-create-request');
    } catch {}
  }
  return next;
}

function accept(next) {
  if (next.code === code && next.version < lastVersion) return;
  const previous = s;
  if (next.version !== lastVersion && lastVersion >= 0) {
    if (
      JSON.stringify(next.rolled) !== JSON.stringify(previous.rolled) &&
      next.rolled.length
    ) {
      play('roll');
      if (!rolling) {
        tableDice.begin();
        tableDice.land(next.rolled);
      }
    } else if (
      JSON.stringify(next.points) !== JSON.stringify(previous.points) ||
      JSON.stringify(next.bar) !== JSON.stringify(previous.bar)
    )
      play('move');
    else if (next.turn !== previous.turn) play('turn');
  }
  s = next;
  code = next.code;
  receivedAt = Date.now();
  networkDown = false;
  if (next.version !== lastVersion) {
    selected = -1;
    lastVersion = next.version;
    render();
  } else updateClocks();
  if (s.winner !== null && !winShown) {
    winShown = true;
    showWinner();
  }
  if (s.winner === null) {
    winShown = false;
    if ($('winnerDialog').open) $('winnerDialog').close();
  }
}
let cachedVersion = -1,
  cachedCode = '',
  cachedMoves = [];
function moves() {
  if (cachedVersion !== s.version || cachedCode !== code) {
    cachedMoves = legalMoves(s);
    cachedVersion = s.version;
    cachedCode = code;
  }
  return s.status === 'playing' && s.turn === s.you && !busy ? cachedMoves : [];
}
function paint() {
  drawBoard($('board'), s, selected, hints ? moves() : [], theme, false);
  tableDice.set(s.rolled.length ? s.rolled : [3, 5]);
  $('offBtn').hidden = !moves().some((m) => m.from === selected && m.to === 25);
}
function render() {
  for (let p = 0; p < 2; p++) {
    const player = s.players[p],
      name = player?.name || (p === 0 ? 'بازیکن سپید' : 'منتظر دوست شما');
    $('name' + p).textContent = name;
    $('player' + p).querySelector('.avatar').textContent =
      player?.name?.[0] || (p === 0 ? 'س' : '؟');
    $('player' + p).classList.toggle(
      'active',
      s.status === 'playing' && s.turn === p,
    );
    $('status' + p).textContent = !player
      ? 'صندلی خالی'
      : s.you === p
        ? s.turn === p && s.status === 'playing'
          ? 'نوبت شما · شما'
          : 'شما'
        : s.turn === p && s.status === 'playing'
          ? 'در حال بازی'
          : 'حریف شما';
    $('off' + p).textContent = fa(s.off[p]) + ' / ۱۵';
    $('pip' + p).textContent = fa(pip(s, p));
  }
  $('roomLabel').textContent = code ? 'میز ' + code : 'بازی دوستانه';
  $('roundLabel').textContent = 'دست ' + fa(s.round || 1);
  $('connection').innerHTML =
    '<i></i> ' +
    (networkDown
      ? 'در حال اتصال مجدد'
      : s.status === 'idle'
        ? 'آماده بازی'
        : s.status === 'waiting'
          ? 'منتظر بازیکن دوم'
          : 'متصل به میز');
  $('connection').style.color = networkDown ? '#d6a076' : '';
  const mine = s.turn === s.you,
    active = s.status === 'playing',
    lm = legalMoves(s),
    hasRolled = s.rolled.length > 0;
  $('turnTitle').textContent =
    s.status === 'idle'
      ? 'جای دوستتان خالی است'
      : s.status === 'waiting'
        ? 'میز شما آماده است'
        : s.winner !== null
          ? 'این دست به پایان رسید'
          : s.opening
            ? 'اولین تاس، آغاز یک داستان'
            : mine
              ? 'نوبت شماست، ' + s.players[s.you].name
              : 'نوبت ' + s.players[s.turn].name;
  $('turnHelp').textContent =
    s.status === 'idle'
      ? 'یک میز بسازید یا با کد دوستتان وارد شوید.'
      : s.status === 'waiting'
        ? 'لینک میز را برای دوستتان بفرستید.'
        : s.winner !== null
          ? 'برای یک دست دیگر آماده‌اید؟'
          : s.opening
            ? 'تاس بزرگ‌تر، بازیکن شروع‌کننده را مشخص می‌کند.'
            : !mine
              ? 'می‌توانید حرکت‌های حریف را روی تخته ببینید.'
              : !hasRolled
                ? 'تاس بریزید و بازی را ادامه دهید.'
                : !lm.length
                  ? 'حرکت دیگری ندارید؛ نوبت را تمام کنید.'
                  : s.bar[s.you]
                    ? 'ابتدا مهره روی بار را وارد زمین کنید.'
                    : selected < 0
                      ? 'یک مهره را لمس کنید؛ مقصدهای مجاز روشن می‌شوند.'
                      : 'حالا یکی از مقصدهای روشن را انتخاب کنید.';
  $('rollBtn').hidden = (active && hasRolled) || s.winner !== null;
  $('rollBtn').textContent =
    s.status === 'idle'
      ? 'ساخت میز بازی'
      : s.status === 'waiting'
        ? 'کپی لینک دعوت'
        : s.opening
          ? 'تاس شروع'
          : 'تاس بریز';
  $('rollBtn').disabled = busy || (active && !mine && !s.opening);
  $('endBtn').hidden = !active || !hasRolled;
  $('endBtn').disabled = busy || !mine || lm.length > 0;
  $('undoBtn').disabled = busy || !mine || !s.undo?.length || s.winner !== null;
  $('resignBtn').hidden = !active;
  $('inviteBtn').textContent = code
    ? 'کپی لینک دعوت · ' + code
    : 'ساخت میز خصوصی';
  $('inviteText').textContent = code
    ? 'کد میز: ' + code + ' — دوستتان می‌تواند با لینک یا این کد وارد شود.'
    : 'میز خودتان را بسازید و لینک بازی را برای دوستتان بفرستید.';
  $('dice').innerHTML = '';
  for (let i = 0; i < 2; i++) {
    $('dice').appendChild(dieElement((s.rolled.length ? s.rolled : [3, 5])[i]));
  }
  if (s.dice.length === 4)
    $('tip').textContent = 'جفت آوردید! این نوبت چهار حرکت دارید.';
  else if (active && s.you >= 0)
    $('tip').textContent =
      s.you === 0
        ? 'شما سپید هستید؛ مهره‌هایتان از خانه ۲۴ به ۱ حرکت می‌کنند.'
        : 'شما سیاه هستید؛ مهره‌هایتان از خانه ۱ به ۲۴ حرکت می‌کنند.';
  if (!s.history.length) {
    $('history').innerHTML =
      '<div class="history-empty"><span>⚄</span><p>هر بازی، یک داستان تازه.<br>داستان شما با اولین تاس شروع می‌شود.</p></div>';
  }
  if (s.history.length) {
    $('history').replaceChildren();
    for (const entry of s.history.slice(0, 4)) {
      const row = document.createElement('div');
      row.className = 'history-row';
      const dot = document.createElement('i'),
        text = document.createElement('span'),
        dice = document.createElement('span');
      text.textContent = entry.text;
      dice.className = 'history-dice';
      dice.textContent = entry.dice
        .map((v) => String.fromCodePoint(0x267f + v))
        .join(' ');
      row.append(dot, text, dice);
      $('history').appendChild(row);
    }
  }
  $('soundBtn').innerHTML = icon(sound ? 'sound' : 'muted');
  $('soundToggle').checked = sound;
  $('hintsToggle').checked = hints;
  updateClocks();
  paint();
}
function dieElement(n) {
  const el = document.createElement('div');
  el.className = 'die';
  el.setAttribute('aria-label', fa(n));
  const map = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };
  for (let j = 0; j < 9; j++) {
    const dot = document.createElement('i');
    if (!map[n].includes(j)) dot.style.visibility = 'hidden';
    el.appendChild(dot);
  }
  return el;
}
function updateClocks() {
  for (let p = 0; p < 2; p++) {
    const remaining = Math.max(
      0,
      s.time[p] -
        (s.status === 'playing' && !s.opening && s.turn === p
          ? Date.now() - receivedAt
          : 0),
    );
    const secs = Math.ceil(remaining / 1000);
    $('clock' + p).textContent =
      String(Math.floor(secs / 60)).padStart(2, '0') +
      ':' +
      String(secs % 60).padStart(2, '0');
    $('track' + p).style.width = (remaining / (s.minutes * 60000)) * 100 + '%';
    $('clock' + p).style.color = remaining < 30000 ? '#e9a58a' : '';
  }
}
async function action(action, extra = {}) {
  if (busy) return;
  audioStart();
  busy = true;
  render();
  if (action === 'roll') {
    rolling = true;
    tableDice.begin();
    $('dice').classList.add('rolling');
    play('roll');
    paint();
  }
  try {
    const [next] = await Promise.all([
      request('action', { code, action, version: s.version, ...extra }),
      action === 'roll'
        ? new Promise((r) => setTimeout(r, 1450))
        : Promise.resolve(),
    ]);
    if (action === 'roll') await tableDice.land(next.rolled);
    accept(next);
  } catch (e) {
    if (action === 'roll') tableDice.cancel();
    toast(
      e.name === 'TimeoutError' || e.name === 'TypeError'
        ? 'ارتباط قطع شد؛ اتصال اینترنت را بررسی کنید.'
        : e.message,
    );
    await poll();
  } finally {
    busy = false;
    rolling = false;
    $('dice').classList.remove('rolling');
    render();
  }
}
function openLobby(mode = 'create') {
  if (s.status === 'playing') {
    toast('برای شروع میز جدید، ابتدا بازی فعلی را تمام کنید.');
    return;
  }
  lobbyMode = mode;
  $('lobbyTitle').textContent =
    mode === 'create' ? 'میز خودتان را بسازید' : 'به میز دوستتان بپیوندید';
  $('minutesLabel').hidden = mode !== 'create';
  $('codeLabel').hidden = mode !== 'join';
  $('roomCode').required = mode === 'join';
  $('lobbySubmit').textContent =
    mode === 'create' ? 'ساخت میز و دریافت لینک' : 'ورود به میز بازی';
  $('switchLobby').textContent =
    mode === 'create' ? 'کد میز دارید؟ وارد شوید' : 'یک میز تازه بسازید';
  $('lobbyError').textContent = '';
  if (!$('lobby').open) $('lobby').showModal();
}
async function invite() {
  if (!code) {
    openLobby();
    return;
  }
  const inviteUrl = new URL('./', location.href);
  inviteUrl.searchParams.set('room', code);
  const url = inviteUrl.href;
  try {
    await navigator.clipboard.writeText(url);
    toast('لینک میز کپی شد؛ برای دوستتان بفرستید.');
  } catch {
    const input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    input.remove();
    toast('لینک میز: ' + url);
  }
}
async function poll() {
  if (!code || polling || busy) return;
  polling = true;
  try {
    const target = code,
      next = await request('state?code=' + target);
    if (code === target) accept(next);
  } catch (e) {
    networkDown = true;
    $('connection').textContent = 'در حال اتصال مجدد…';
    $('connection').style.color = '#d6a076';
  } finally {
    polling = false;
  }
}
function showWinner() {
  $('winnerName').textContent = s.players[s.winner].name + ' برنده شد!';
  $('winnerReason').textContent =
    s.reason === 'time'
      ? 'زمان حریف به پایان رسید.'
      : s.reason === 'resign'
        ? 'حریف از ادامه بازی انصراف داد.'
        : 'هر ۱۵ مهره با موفقیت از تخته خارج شد.';
  $('rematchBtn').disabled = false;
  $('rematchBtn').textContent = 'درخواست بازی دوباره';
  if (!$('winnerDialog').open) $('winnerDialog').showModal();
  play('win');
}
$('lobbyForm').onsubmit = async (e) => {
  e.preventDefault();
  audioStart();
  $('lobbySubmit').disabled = true;
  $('lobbyError').textContent = '';
  try {
    const name = $('playerName').value.trim();
    if (!name) throw Error('نام خود را وارد کنید');
    const data = {
      name,
      minutes: +$('minutes').value,
      code: $('roomCode').value.trim().toUpperCase(),
    };
    const next = await request(
      lobbyMode === 'create' ? 'create' : 'join',
      data,
    );
    lastVersion = -1;
    winShown = false;
    accept(next);
    try {
      localStorage.setItem('nard-room', code);
      localStorage.setItem('nard-name', name);
    } catch {}
    history.replaceState(null, '', '?room=' + code);
    $('lobby').close();
    toast(
      lobbyMode === 'create'
        ? 'میز ساخته شد؛ لینک دعوت را کپی کنید.'
        : 'به میز خوش آمدید!',
    );
  } catch (e) {
    $('lobbyError').textContent = e.message;
  } finally {
    $('lobbySubmit').disabled = false;
  }
};
$('board').onclick = (e) => {
  audioStart();
  if (busy || s.status !== 'playing' || s.turn !== s.you || s.opening) return;
  const hit = hitPoint($('board'), e, s),
    lm = moves();
  const candidates = lm
    .filter((m) => m.from === selected && m.to === hit)
    .sort((a, b) => a.die - b.die);
  if (candidates.length) {
    action('move', candidates[0]);
    return;
  }
  if (lm.some((m) => m.from === hit)) {
    selected = hit;
    render();
  } else {
    selected = -1;
    paint();
    if (!s.rolled.length) toast('اول تاس بریزید.');
  }
};
$('offBtn').onclick = () => {
  const m = moves().find((m) => m.from === selected && m.to === 25);
  if (m) action('move', m);
};
$('rollBtn').onclick = () =>
  s.status === 'idle'
    ? openLobby()
    : s.status === 'waiting'
      ? invite()
      : action('roll');
$('endBtn').onclick = () => action('end');
$('undoBtn').onclick = () => action('undo');
$('newBtn').onclick = () => openLobby();
$('inviteBtn').onclick = invite;
$('joinBtn').onclick = () => openLobby('join');
$('switchLobby').onclick = () =>
  openLobby(lobbyMode === 'join' ? 'create' : 'join');
$('rulesBtn').onclick = $('tipRules').onclick = () => $('rules').showModal();
$('settingsBtn').onclick = () => $('settings').showModal();
for (const el of document.querySelectorAll('[data-close]'))
  el.onclick = () => el.closest('dialog').close();
for (const dialog of document.querySelectorAll('dialog'))
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        dialog.close();
    }
  });
function setSound(value) {
  sound = value;
  try {
    localStorage.setItem('nard-sound', String(sound));
  } catch {}
  audioStart();
  render();
  if (value) play('move');
}
$('soundBtn').onclick = () => setSound(!sound);
$('soundToggle').onchange = (e) => setSound(e.target.checked);
$('theme').value = theme;
$('theme').onchange = (e) => {
  theme = e.target.value;
  try {
    localStorage.setItem('nard-theme', theme);
  } catch {}
  paint();
};
$('fullBtn').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('boardWrap').requestFullscreen();
  } catch {
    toast('نمای تمام‌صفحه در این مرورگر پشتیبانی نمی‌شود.');
  }
};
$('resignBtn').onclick = () => {
  if (confirm('از این دست انصراف می‌دهید؟ حریف برنده می‌شود.'))
    action('resign');
};
$('rematchBtn').onclick = async () => {
  try {
    const next = await request('rematch', { code });
    accept(next);
    if (s.winner === null) {
      $('winnerDialog').close();
      toast('یک دست تازه!');
    } else {
      $('rematchBtn').disabled = true;
      $('rematchBtn').textContent = 'منتظر موافقت دوستتان…';
    }
  } catch (e) {
    toast(e.message);
  }
};
$('hintsToggle').onchange = (e) => {
  hints = e.target.checked;
  try {
    localStorage.setItem('nard-hints', String(hints));
  } catch {}
  paint();
};
$('settingsBtn').innerHTML = icon('settings');
$('undoBtn').innerHTML = icon('undo');
$('fullBtn').innerHTML = icon('full');
new ResizeObserver(() => paint()).observe($('boardWrap'));
setInterval(updateClocks, 250);
setInterval(() => {
  if (!document.hidden) poll();
}, 1200);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) poll();
});
setInterval(() => {
  if (
    hints &&
    s.status === 'playing' &&
    s.turn === s.you &&
    s.dice.length &&
    !busy
  )
    paint();
}, 90);
render();
async function restore() {
  let saved = '';
  try {
    saved = localStorage.getItem('nard-room') || '';
  } catch {}
  const incoming = new URLSearchParams(location.search)
    .get('room')
    ?.toUpperCase();
  const candidate = incoming || saved;
  if (!candidate) return;
  try {
    const next = await request('state?code=' + candidate);
    accept(next);
    if (s.winner === null && $('winnerDialog').open) $('winnerDialog').close();
  } catch {
    if (incoming) {
      $('roomCode').value = incoming;
      openLobby('join');
    }
  }
}
restore();
