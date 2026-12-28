const lamp = document.getElementById('lamp');
const scene = document.querySelector('.scene');
const desk = document.getElementById('desk');
const layers = desk.querySelectorAll('.layer');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 1. The lamp follows the cursor; the objects on the desk shift at different depths (parallax).
let pendingLamp = null;
let lampFrame = 0;
function paintLamp(px, py) {
  const x = px / window.innerWidth;
  const y = py / window.innerHeight;
  const spot = document.getElementById('spot');
  let sx, sy;
  if (spot) {
    const r = spot.getBoundingClientRect();
    if (r.width && r.height) {
      sx = Math.max(0, Math.min(100, (px - r.left) / r.width * 100)) + '%';
      sy = Math.max(0, Math.min(100, (py - r.top) / r.height * 100)) + '%';
    }
  }
  lamp.style.transform = `translate3d(${px}px,${py}px,0)`;
  scene.style.setProperty('--lx', (x * 100) + '%');
  scene.style.setProperty('--ly', (y * 100) + '%');
  if (sx !== undefined) {
    spot.style.setProperty('--sx', sx);
    spot.style.setProperty('--sy', sy);
  }
  if (reduce) return;
  layers.forEach((l) => {
    const d = Number(l.dataset.depth);
    l.style.transform = `translate(${(0.5 - x) * d}px, ${(0.5 - y) * d * 0.6}px)`;
  });
}
function moveLamp(e) {
  pendingLamp = { x: e.clientX, y: e.clientY };
  if (lampFrame) return;
  lampFrame = requestAnimationFrame(() => {
    lampFrame = 0;
    if (pendingLamp) paintLamp(pendingLamp.x, pendingLamp.y);
  });
}
window.addEventListener('pointermove', moveLamp, { passive: true });

document.querySelectorAll('.obj').forEach((el) => {
  const d = document.createElement('span');
  d.className = 'beam-dust';
  d.setAttribute('aria-hidden', 'true');
  d.innerHTML = '<i></i><i></i><i></i><i></i><i></i>';
  el.prepend(d);
});

// 2. Rain on the window: slanted streaks drawn on a canvas.
const canvas = document.getElementById('rain');
const ctx = canvas.getContext('2d');
let w, h, drops = [];
function resize() {
  w = canvas.width = window.innerWidth;
  h = canvas.height = window.innerHeight;
  drops = Array.from({ length: Math.floor(w / 7) }, () => ({
    x: Math.random() * w, y: Math.random() * h,
    len: 10 + Math.random() * 22, speed: 3 + Math.random() * 5, a: 0.15 + Math.random() * 0.35
  }));
}
function rain() {
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 1;
  drops.forEach((d) => {
    ctx.strokeStyle = `rgba(232,221,202,${d.a})`;
    ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.len * 0.12, d.y + d.len); ctx.stroke();
    d.y += d.speed; d.x -= d.speed * 0.12;
    if (d.y > h) { d.y = -d.len; d.x = Math.random() * w; }
  });
  requestAnimationFrame(rain);
}
resize();
window.addEventListener('resize', resize);
if (reduce) canvas.style.display = 'none';   // no moving rain for people who prefer reduced motion
else rain();

// 3. Navigation between the three states: "hall" (landing), "archive" (the room), "story" (one object).
//    The current state is stored on <body data-view="...">, and CSS shows/hides each part from that.
const hallPage = document.querySelector('.page');
const archiveEl = document.getElementById('archive');
const storyEl = document.getElementById('story');
let lastObj = null;   // remembers which object you opened, so focus returns to it

const VIEWS = { hall: hallPage, archive: archiveEl, story: storyEl, letters: document.getElementById('letters'), photos: document.getElementById('photos'), songs: document.getElementById('songs'), letterReader: document.getElementById('letterReader'), thread: document.getElementById('thread'), ending: document.getElementById('ending') };
const IDS = ['letter', 'ticket', 'pages', 'key', 'record'];
const found = {};                       // what the visitor has discovered so far (kept while the page is open)
IDS.forEach((i) => { found[i] = { detail: false }; });
let currentId = null;

const PASSPHRASE = 'beche';
const gate = document.getElementById('gate');
const gateForm = document.getElementById('gateForm');
const gateInput = document.getElementById('gateInput');
const gateError = document.getElementById('gateError');
const gateKey = 'memory-archive-unlocked';
let pendingView = null;

function readUnlocked() {
  try { return sessionStorage.getItem(gateKey) === '1'; } catch { return false; }
}
function gateOpen() { return document.documentElement.dataset.locked === 'true'; }
function showGate(view) {
  pendingView = view;
  gateError.textContent = '';
  gateInput.value = '';
  gate.inert = false;
  document.documentElement.dataset.locked = 'true';
  updateSound();
  gateInput.focus({ preventScroll: true });
}
function closeGate(unlocked) {
  pendingView = null;
  document.documentElement.dataset.locked = 'false';
  gate.inert = true;
  if (unlocked) {
    try { sessionStorage.setItem(gateKey, '1'); } catch {}
  }
  updateSound();
}
gate.inert = true;
gateForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (gateInput.value.trim().toLowerCase() === PASSPHRASE) {
    const next = pendingView;
    closeGate(true);
    if (next) go(next);
    return;
  }
  gateError.textContent = 'That is not the word.';
  gate.classList.remove('shake');
  void gate.offsetWidth;
  gate.classList.add('shake');
  gateInput.select();
});

function go(view) {
  if (view === 'letters' && !readUnlocked()) { showGate(view); return; }
  closePhoto();
  if (view !== 'songs') stopSong();
  document.body.dataset.view = view;
  // "inert" stops hidden parts being clicked or tabbed into
  Object.keys(VIEWS).forEach((k) => { VIEWS[k].inert = k !== view; if (k !== 'hall') VIEWS[k].scrollTop = 0; });
  if (view !== 'story') closeDetail(true);
  if (view === 'archive') renderArchive();
  if (view === 'letters') loadLetters().then(renderLetters);
  if (view === 'photos') loadPhotos().then(renderPhotos);
  if (view === 'thread') renderThread();
  updateSound();
}

// 4. The five stories.
const memories = {
  letter: { sym: 's-letter', scene: 's-letter-scene', no: 'No. 01', title: 'The Letters', tag: 'Some words are braver on paper.',
    p1: 'A collection of words, some written and some typed. Things that felt too important to let disappear. Each one holds a piece of a story that I think deserves to be remembered.',
    p2: 'Written across different days, in different moods, and at different hours. Some were long, some barely a sentence, but each captured a moment exactly as it was.',
    found: 'Found beneath a desk blotter. Seal unbroken.' },
  ticket: { sym: 's-ticket', scene: 's-ticket-scene', no: 'No. 02', title: 'The Bus Tickets', tag: 'Collecting on your behalf.',
    p1: 'I don\'t think I would\'ve ever started collecting bus tickets if it weren\'t for you. You liked keeping them, so I started doing it too. I\'d save the ones I got on my way somewhere, sometimes give you a few. I don\'t think you collect them anymore, but I still remember those days. It\'s funny how I picked up something so random just because you liked it. Anyway, here\'s a little reminder of that.',
    p2: "You don't collect them anymore, I think, but I still have a few tucked away. Not because they're particularly special, just because they remind me of a rather nice little phase we had.",
    found: 'Found in a coat pocket, tucked in the lining.' },
  pages: { sym: 's-book', scene: 's-book-scene', no: 'No. 03', title: 'The Photographs', tag: 'Proof that we were here, once.',
    p1: "Some were taken on days worth remembering. Others were taken for absolutely no reason. Blurry faces, terrible angles, familiar places and people who definitely weren't ready for the camera. (bhetore nijer ekta pic dekhle bujde parbi amar ref) :)",
    p2: "Funny how the little rectangles called photographs hold moments we barely thought about at the time. Things have changed since then, but here they are, still looking exactly as they did.",
    found: 'Collected from old chats & forgotten group messages.' },
  key: { sym: 's-key', scene: 's-key-scene', no: 'No. 04', title: 'The Silk', tag: 'It opens a door that is no longer there.',
    p1: "I remember how I ventured out to know what was her favourite chocolate. I asked you and asked whether I should give her a dark chocolate. And you explained that 'the silk' is always the best choice.",
    p2: "First time in life I met a person whose go to choice is silk, its sad I will never come to understand your tastebuds, but atleast I got to know what your favourite chocolate was. ;)",
    found: 'Found at the back of a kitchen drawer.' },
  record: { sym: 's-record', scene: 's-record-scene', no: 'No. 05', title: 'Side A, Side B', tag: 'Two sides, two languages yet the same emotions.',
    p1: "Our relation wouldn't be what it is now if not for the existence of the people we once loved who left. Which is why I made this section dedicated to not them but our longing and desires which they would never witness",
    p2: "To the nights when we were the unpaid therapist for each other. Even though they never saw our sorrow, we are witnesses to each others anguish and pain. Lets hope the next time we see this, we have a someone in our lives who loves us into oblivion and can join our broken parts. And they stay with us even if the broken shards make them bleed because for them we are worth it.",
    found: 'Found in a sleeve two sizes too large.' }
};

// 5. Hidden details for each object (the story text above stays visible always).
const extras = {
  letter: { hot: [16, 18, 68, 64], cue: 'Hold the letter to the lamp', cueOpen: 'Lower the letter',
    aria: 'Hold the letter to the lamp to reveal a pencilled note', kick: 'In pencil, beneath the seal',
    text: 'I wanted to ask you to stay. I wrote “farewell” instead.', line: 'I wanted to ask you to stay.' },
  ticket: { hot: [28, 12, 44, 76], cue: 'Turn the ticket over', cueOpen: 'Turn it face up again',
    aria: 'Turn the ticket over to read the faded note on its back', kick: 'On the back, in fading ink',
    text: 'Congratulations, you made me collect public transport trash. :)', line: 'Every ticket now holds a memory' },
  pages: { hot: [18, 8, 64, 78], cue: 'Look beneath the camera', cueOpen: 'Close the inscription',
    aria: 'Look at the paper below the Polaroid', kick: 'Scribbled on a sticky note.',
    text: 'Filled with empty paper reels of regret for being never used.', line: 'Wasted moments by not capturing the memories.' },
  key: { hot: [24, 18, 52, 64], cue: 'Touch the silk', cueOpen: 'Let the silk fall',
    aria: 'Touch the silk to reveal the hidden note', kick: 'Tucked beneath the fold',
    text: "When a person offers you dark chocolate, they don't mean you are fat, but because it tastes good.", line: 'Dark chocolates do taste good.' },
  record: { hot: [16, 25, 48, 62], cue: 'Open the sleeve', cueOpen: 'Slide the note back',
    aria: 'Open the record sleeve to find a hidden handwritten note', kick: 'Folded inside the sleeve',
    text: "Side A is from you to 'him'. Side B is from me to 'her'.", line: 'A memory of our once loved ones.' }
};
const spotNode = document.getElementById('spot');
const hot = document.getElementById('hot');
const detail = document.getElementById('detail');
const cue = document.getElementById('cue');
let closeTimer = null;

function setCue() {
  if (!currentId) return;
  const x = extras[currentId];
  cue.textContent = (spotNode.classList.contains('open') ? x.cueOpen : x.cue) + ' (click or tap)';
}
function openDetail() {
  if (!currentId) return;
  clearTimeout(closeTimer);
  detail.hidden = false;
  void detail.offsetWidth;                    // lets the browser register the start state so the fade/slide plays
  spotNode.classList.add('open', 'seen');
  hot.setAttribute('aria-expanded', 'true');
  found[currentId].detail = true;
  setCue();
}
function closeDetail(instant) {
  spotNode.classList.remove('open');
  hot.setAttribute('aria-expanded', 'false');
  clearTimeout(closeTimer);
  if (instant) detail.hidden = true;
  else closeTimer = setTimeout(() => { if (!spotNode.classList.contains('open')) detail.hidden = true; }, 1100);
  setCue();
}

function openStory(id) {
  currentId = id;
  closeDetail(true);
  const m = memories[id], x = extras[id];
  document.getElementById('stUse').setAttribute('href', '#' + (m.scene || m.sym));
  const stSvg = document.getElementById('stSvg');
  stSvg.setAttribute('aria-label', m.title);
  if (id === 'letter') stSvg.dataset.enter = 'letters'; else delete stSvg.dataset.enter;
  document.getElementById('lettersBtn').hidden = id !== 'letter';
  document.getElementById('photosBtn').hidden = id !== 'pages';
  document.getElementById('songABtn').hidden = id !== 'record';
  document.getElementById('songBBtn').hidden = id !== 'record';
  document.getElementById('stNo').textContent = m.no;
  document.getElementById('stTitle').textContent = m.title;
  document.getElementById('stTag').textContent = m.tag;
  document.getElementById('stP1').textContent = m.p1;
  document.getElementById('stP2').textContent = m.p2;
  document.getElementById('stFound').textContent = m.found;
  spotNode.classList.toggle('real', !!m.scene);   // only objects with a photographic scene get the moving lamp
  spotNode.dataset.obj = id; spotNode.dataset.detail = id;
  spotNode.classList.toggle('seen', found[id].detail);
  hot.style.left = x.hot[0] + '%'; hot.style.top = x.hot[1] + '%'; hot.style.width = x.hot[2] + '%'; hot.style.height = x.hot[3] + '%';
  hot.setAttribute('aria-label', x.aria);
  detail.className = 'detail d-' + id;
  document.getElementById('dKick').textContent = x.kick;
  document.getElementById('dText').textContent = x.text;
  setCue();
  go('story');
}

// 6. The archive room remembers what you found; the thread view gathers the lines into one letter.
function foundCount() { return IDS.filter((i) => found[i].detail).length; }
function renderArchive() {
  IDS.forEach((id) => {
    const b = archiveEl.querySelector('.obj[data-open="' + id + '"]');
    b.classList.toggle('seen', found[id].detail);
    b.querySelector('.sr').textContent = found[id].detail ? ' (hidden detail found)' : '';
  });
  document.getElementById('arCount').textContent = 'Hidden details found: ' + foundCount() + ' of 5';
}
function renderThread() {
  const names = { letter: 'letter', ticket: 'ticket', pages: 'book', key: 'key', record: 'record' };
  document.getElementById('tlines').innerHTML = IDS.map((id) => {
    const m = memories[id], f = found[id].detail;
    return '<li class="' + (f ? 'lit' : '') + '"><span class="node"><svg viewBox="0 0 200 160" aria-hidden="true"><use href="#' + m.sym + '"/></svg></span><div><b>' + m.title + '</b>' +
      (f ? '<p class="ink">' + extras[id].line + '</p>'
         : '<p class="dim">Not found yet.<button class="linkbtn" type="button" data-open="' + id + '">Open the ' + names[id] + '</button></p>') + '</div></li>';
  }).join('');
  const n = foundCount();
  document.getElementById('thCount').textContent = n === 5 ? 'The letter is whole.' : n + ' of 5 lines found. You can break the seal now, or go back for the rest.';
}

const LETTERS_DIR = 'assets/letters/';
const SENDERS = { A: 'From Me', T: 'From You' };
let letterData = [];

function byOrder(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
function encodeAssetPath(path) {
  return String(path).split('/').map((part) => encodeURIComponent(part)).join('/');
}
function letterDate(folder) {
  const match = /^L\d+_(\d{2})_(\d{2})_(\d{4})(?:_([AT]))?$/i.exec(folder);
  if (!match) return '';
  const day = Number(match[1]);
  const month = Number(match[2]);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1] || String(month);
  return String(day).padStart(2, '0') + ' ' + mon + ' ' + match[3];
}

// These entries mirror the actual folders in assets/letters/.
// Static hosting cannot enumerate folders, so the known filenames are listed here.
const LETTER_MANIFEST = [
  { folder: 'L1_01_10_2024_T', pages: ['p1.png', 'p2.png'] },
  { folder: 'L2_31_12_2024_T', pages: ['p1.png'] },
  { folder: 'L3_01_01_2025_A', pages: ['p1.png'] },
  { folder: 'L4_01_02_2025_T', label: 'In the last months of class 10', pages: ['p1.png'] },
  { folder: 'L5_05_03_2025_T', pages: ['p1.png'] },
  { folder: 'L6_09_08_2025_T', pages: ['p1.png'] },
  { folder: 'L7_02_10_2025_T', pages: ['p1.png'] },
  { folder: 'L8_25_12_2026_T', pages: ['p1.png', 'p2.png'] }
];

async function loadLetters() {
  letterData = LETTER_MANIFEST.map((entry) => {
    const suffix = /_([AT])$/i.exec(entry.folder);
    return {
      folder: entry.folder,
      date: letterDate(entry.folder),
      label: entry.label || letterDate(entry.folder),
      by: suffix ? (SENDERS[suffix[1].toUpperCase()] || '') : '',
      pages: entry.pages.map((page) => LETTERS_DIR + encodeURIComponent(entry.folder) + '/' + encodeAssetPath(page))
    };
  }).sort((a, b) => byOrder(a.folder, b.folder));
  return letterData;
}
function renderLetters(letters) {
  const shelf = document.getElementById('letterShelf');
  if (!letters.length) {
    shelf.innerHTML = '<p class="room-note">No letters yet. Add your letter folders and page filenames to assets/letters/letters.json.</p>';
    return;
  }
  shelf.innerHTML = letters.map((l, i) =>
    '<button class="lcard" type="button" data-letter="' + i + '">' +
    '<img src="' + l.pages[0] + '" alt="First page of the letter dated ' + escapeHtml(l.date) + '">' +
    '<span class="lab"><small>No. ' + String(i + 1).padStart(2, '0') + (l.by ? ' · ' + escapeHtml(l.by) : '') + '</small><b>' + escapeHtml(l.label) + '</b></span></button>').join('');
}
const PHOTOS_DIR = 'assets/images/';
const PHOTOS_JSON = PHOTOS_DIR + 'photos.json';
const PHOTO_FRAME = 'assets/polaroid.png';
// Fallback list matches the numbered image files in the supplied project tree.
const PHOTO_FILES = ['1.png', '2.png', '3.png', '4.png', '5.png', '6.png', '7.png', '8.png', '9.png'];

function createPolaroid({ photo, msg }) {
  const wrap = document.createElement('div');
  wrap.className = 'polaroid';
  const img = document.createElement('img');
  img.className = 'polaroid-photo';
  img.src = photo;
  img.alt = msg || 'A photograph';
  const frame = document.createElement('img');
  frame.className = 'polaroid-frame';
  frame.src = PHOTO_FRAME;
  frame.alt = '';
  frame.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('p');
  caption.className = 'polaroid-caption';
  caption.textContent = msg || '';
  wrap.append(img, frame, caption);
  return wrap;
}
function photoAssetUrl(file) {
  const value = String(file || '').trim();
  if (/^(https?:)?\/\//i.test(value) || /^(data:|blob:)/i.test(value)) return value;
  const relative = value.replace(/^\.\//, '').replace(/^\//, '').replace(/^assets\/images\//, '');
  return PHOTOS_DIR + encodeAssetPath(relative);
}
function normalizePhotoEntry(value, fallbackNumber) {
  const fallbackFile = PHOTO_FILES[fallbackNumber - 1] || '';
  if (typeof value === 'string') {
    const text = value.trim();
    const looksLikePath = /\.(png|jpe?g|webp|gif|avif)(?:[?#].*)?$/i.test(text) || /^(https?:)?\/\//i.test(text);
    return {
      number: fallbackNumber,
      file: looksLikePath ? text : fallbackFile,
      msg: looksLikePath ? '' : text
    };
  }
  if (!value || typeof value !== 'object') return null;
  return {
    number: Number(value.number) || fallbackNumber,
    file: value.image || value.src || value.file || fallbackFile,
    msg: value.msg || value.message || value.caption || ''
  };
}


async function readJsonFile(url, label = 'JSON file') {
  const response = await fetch(url, { cache: 'no-store' });

  if (!response.ok) {
    throw new Error(`${label}: HTTP ${response.status}`);
  }

  return response.json();
}

async function loadPhotos() {
  let manifest = null;
  try {
    manifest = await readJsonFile(PHOTOS_JSON, 'Photographs manifest');
  } catch (error) {
    // The numbered files remain usable even when photos.json is absent or malformed.
    console.warn('Could not load ' + PHOTOS_JSON + '; using the numbered photographs from the project tree.', error);
  }

  let entries = [];
  if (Array.isArray(manifest)) {
    entries = manifest.map((item, index) => normalizePhotoEntry(item, index + 1));
  } else if (manifest && Array.isArray(manifest.photos)) {
    entries = manifest.photos.map((item, index) => normalizePhotoEntry(item, index + 1));
  } else if (manifest && typeof manifest === 'object') {
    entries = Object.keys(manifest)
      .sort((a, b) => Number(a) - Number(b) || byOrder(a, b))
      .map((key, index) => normalizePhotoEntry(manifest[key], Number(key) || index + 1));
  }

  // If the manifest is empty, show all known numbered images without captions.
  if (!entries.length) {
    entries = PHOTO_FILES.map((file, index) => ({ number: index + 1, file, msg: '' }));
  }

  return entries
    .filter((entry) => entry && entry.file)
    .sort((a, b) => a.number - b.number)
    .map((entry) => ({ photo: photoAssetUrl(entry.file), msg: String(entry.msg || '') }));
}
const photoLightbox = document.getElementById('photoLightbox');
const photoLightboxInner = document.getElementById('photoLightboxInner');
function openPhoto(photo, msg) {
  photoLightboxInner.replaceChildren(createPolaroid({ photo, msg }));
  photoLightbox.hidden = false;
}
function closePhoto() {
  photoLightbox.hidden = true;
  photoLightboxInner.replaceChildren();
}
function renderPhotos(items) {
  const grid = document.getElementById('photoGrid');
  grid.replaceChildren();
  if (!items.length) {
    const note = document.createElement('p');
    note.className = 'room-note';
    note.textContent = 'No photographs yet. Add your image filenames and captions to assets/images/photos.json.';
    grid.appendChild(note);
    return;
  }
  items.forEach((item) => grid.appendChild(createPolaroid(item)));
}
function openLetterPages(i) {
  const l = letterData[i];
  if (!l) return;
  // document.getElementById('rdTitle').textContent = l.date;
  // document.getElementById('rdBy').textContent = l.by;
  document.getElementById('readerPages').innerHTML = l.pages.map((src, n) =>
    '<figure><img src="' + src + '" alt="Page ' + (n + 1) + ' of the letter dated ' + escapeHtml(l.date) + '" loading="lazy">' +
    '<figcaption>Page ' + (n + 1) + ' of ' + l.pages.length + '</figcaption></figure>').join('');
  go('letterReader');
}

// 7. One click listener handles every button: data-open="..." opens a story, data-go="..." changes state.
document.addEventListener('click', (e) => {
  if (e.target.closest('.lightbox')) {
    if (!e.target.closest('.polaroid')) closePhoto();
    return;
  }
  const photoCard = e.target.closest('.photo-grid .polaroid');
  if (photoCard) {
    openPhoto(photoCard.querySelector('.polaroid-photo').src, photoCard.querySelector('.polaroid-caption').textContent);
    return;
  }
  const card = e.target.closest('.lcard[data-letter]');
  if (card) { openLetterPages(Number(card.dataset.letter)); return; }
  const opener = e.target.closest('[data-open]');
  if (opener) {
    lastObj = opener.classList.contains('obj') ? opener : archiveEl.querySelector('.obj[data-open="' + opener.dataset.open + '"]');
    openStory(opener.dataset.open); return;
  }
  const tab = e.target.closest('.song-tab');
  if (tab) { selectSong(tab.dataset.song, true); return; }
  const mover = e.target.closest('[data-go]');
  if (mover) {
    go(mover.dataset.go);
    if (mover.dataset.song) selectSong(mover.dataset.song, true);
  }
});
document.getElementById('stSvg').addEventListener('click', () => {
  if (currentId === 'letter' && !spotNode.classList.contains('open')) go('letters');
});
document.getElementById('letterReader').addEventListener('click', (e) => {
  if (e.target.closest('.vtop, .reader-pages figure, button, a')) return;
  go('letters');
});
hot.addEventListener('click', () => { if (spotNode.classList.contains('open')) closeDetail(); else openDetail(); });
// Esc steps backwards: open detail -> story -> archive -> hall (thread and ending go back to the archive)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (gateOpen()) { closeGate(false); return; }
  if (!photoLightbox.hidden) { closePhoto(); return; }
  const v = document.body.dataset.view;
  if (v === 'story' && spotNode.classList.contains('open')) { closeDetail(); return; }
  const back = { story: 'archive', archive: 'hall', letters: 'story', photos: 'story', songs: 'story', letterReader: 'letters', thread: 'archive', ending: 'archive' }[v];
  if (back) go(back);
});

// 8. Background music (yellow.mp4) and the two voice-note songs.
const yellowAudio = document.getElementById('yellowAudio');
const songAudio = document.getElementById('songAudio');
const cdWrap = document.getElementById('cdWrap');
const cdImg = document.getElementById('cdImg');
const songLyrics = document.getElementById('songLyrics');
const soundBtn = document.getElementById('soundBtn');




const playerPlay = document.getElementById('playerPlay');
const playerProgress = document.getElementById('playerProgress');
const playerCurrent = document.getElementById('playerCurrent');
const playerDuration = document.getElementById('playerDuration');

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00';

  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);

  return `${mins}:${String(secs).padStart(2, '0')}`;
}

let scrubbing = false, pointerActive = false;

function updatePlayer() {
  const duration = Number.isFinite(songAudio.duration) ? songAudio.duration : 0;
  const percent = scrubbing
    ? Number(playerProgress.value)
    : duration ? (songAudio.currentTime / duration) * 100 : 0;
  const current = scrubbing ? (percent / 100) * duration : (songAudio.currentTime || 0);

  if (!scrubbing) playerProgress.value = percent;
  playerProgress.style.setProperty('--progress', `${percent}%`);
  playerCurrent.textContent = formatTime(current);
  playerDuration.textContent = formatTime(duration);
}

playerPlay.addEventListener('click', async () => {
  if (songAudio.paused) {
    try {
      await songAudio.play();
    } catch (error) {
      console.error('Playback failed:', error);
    }
  } else {
    songAudio.pause();
  }
});

playerProgress.addEventListener('pointerdown', () => { pointerActive = scrubbing = true; });
function endScrub() {
  pointerActive = false;
  scrubbing = false;
  updatePlayer();
}
window.addEventListener('pointerup', () => { if (pointerActive) endScrub(); });
window.addEventListener('pointercancel', () => { if (pointerActive) endScrub(); });
playerProgress.addEventListener('input', () => {
  scrubbing = true;
  const percent = Number(playerProgress.value);
  playerProgress.style.setProperty('--progress', `${percent}%`);
  const duration = songAudio.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  playerCurrent.textContent = formatTime((percent / 100) * duration);
  const seekable = songAudio.seekable;
  if (seekable.length && seekable.end(seekable.length - 1) <= 0) return;
  const target = (percent / 100) * duration;
  const start = seekable.length ? seekable.start(0) : 0;
  const end = seekable.length ? Math.min(seekable.end(seekable.length - 1), duration) : duration;
  songAudio.currentTime = Math.min(Math.max(target, start), end);
});
playerProgress.addEventListener('change', () => { if (!pointerActive) endScrub(); });

songAudio.addEventListener('play', () => {
  playerPlay.classList.add('playing');
  playerPlay.setAttribute('aria-label', 'Pause');
});

songAudio.addEventListener('pause', () => {
  playerPlay.classList.remove('playing');
  playerPlay.setAttribute('aria-label', 'Play');
});

['loadedmetadata', 'durationchange', 'timeupdate'].forEach(event => {
  songAudio.addEventListener(event, updatePlayer);
});
songAudio.addEventListener('seeked', () => { if (!pointerActive) scrubbing = false; updatePlayer(); });

songAudio.addEventListener('ended', () => {
  if (!pointerActive) scrubbing = false;
  playerPlay.classList.remove('playing');
  playerPlay.setAttribute('aria-label', 'Play');
  updatePlayer();
});




const MUSIC_DIR = 'assets/music/';
const SONGS = {
  A: { src: MUSIC_DIR + 'A.mp3', fallbackSrc: MUSIC_DIR + 'A.m4a', lrc: MUSIC_DIR + 'A.lrc',
       art: ['assets/A.png', MUSIC_DIR + 'A.png', 'assets/a.png', MUSIC_DIR + 'a.png'] },
  B: { src: MUSIC_DIR + 'B.mp3', fallbackSrc: MUSIC_DIR + 'B.m4a', lrc: MUSIC_DIR + 'B.lrc',
       art: ['assets/B.png', MUSIC_DIR + 'B.png', 'assets/b.png', MUSIC_DIR + 'b.png'] }
};
let bgOn = true, currentSong = null, liricle = null, playToken = 0;

function updateSound() {
  const shouldPlay = bgOn && document.documentElement.dataset.locked !== 'true' && document.body.dataset.view !== 'songs' && songAudio.paused;
  if (shouldPlay) { yellowAudio.volume = 0.85; yellowAudio.play().catch(() => {}); }
  else yellowAudio.pause();
  soundBtn.classList.toggle('on', bgOn);
  soundBtn.setAttribute('aria-pressed', bgOn ? 'true' : 'false');
  document.getElementById('soundTxt').textContent = bgOn ? 'Sound on' : 'Sound off';
}
soundBtn.addEventListener('click', () => { bgOn = !bgOn; updateSound(); });
document.addEventListener('pointerdown', () => {
  if (bgOn && document.documentElement.dataset.locked !== 'true' && document.body.dataset.view !== 'songs' && songAudio.paused && yellowAudio.paused) {
    yellowAudio.play().catch(() => {});
  }
}, { passive: true });

function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function setCdArt(key) {
  const list = SONGS[key].art;
  let i = 0, retried = false;
  const tryNext = () => {
    if (i >= list.length) {
      if (retried) { cdImg.removeAttribute('src'); return; }
      retried = true;
      i = 0;
      cdImg.src = list[i++] + '?t=' + Date.now();
      return;
    }
    cdImg.src = list[i++];
  };
  cdImg.onerror = tryNext;
  tryNext();
}
function renderLyrics(lines) {
  if (!lines || !lines.length) {
    songLyrics.innerHTML = '<p class="empty">No synced lyrics yet. Add ' + (currentSong === 'A' ? 'A.lrc' : 'B.lrc') + ' in assets/music/.</p>';
    return;
  }
  const padded = ['<p class="line blank" aria-hidden="true"></p>']
    .concat(lines.map((l, i) => '<p class="line" data-i="' + i + '">' + escapeHtml(String(l.text || '')) + '</p>'))
    .concat('<p class="line blank" aria-hidden="true"></p>');
  songLyrics.innerHTML = '<div class="lyrics-track">' + padded.join('') + '</div>';
  highlightLyric({ index: 0 });
}
function highlightLyric(line) {
  const idx = line ? Number(line.index) : 0;
  const items = songLyrics.querySelectorAll('.line[data-i]');
  items.forEach((p) => {
    const i = Number(p.dataset.i);
    p.classList.toggle('active', i === idx);
    p.classList.toggle('prev', i === idx - 1);
    p.classList.toggle('next', i === idx + 1);
  });
  const track = songLyrics.querySelector('.lyrics-track');
  const first = items[0];
  if (track && first) track.style.transform = 'translateY(' + (-idx * first.getBoundingClientRect().height) + 'px)';
}
function loadLyrics(key) {
  renderLyrics([]);
  if (typeof Liricle === 'undefined') return;
  liricle = new Liricle();
  liricle.on('load', (data) => renderLyrics(data.lines));
  liricle.on('loaderror', () => renderLyrics([]));
  liricle.on('sync', (line) => highlightLyric(line));
  liricle.load({ url: SONGS[key].lrc });
}
function selectSong(key, autoplay) {
  if (!SONGS[key]) return;
  currentSong = key;
  const token = ++playToken;
  document.querySelectorAll('.song-tab').forEach((b) => b.classList.toggle('active', b.dataset.song === key));
  setCdArt(key);

  if (songAudio.dataset.song !== key) {
    songAudio.pause();
    songAudio.replaceChildren();

    // Put MP3 first for broad browser support, with M4A as a fallback source.
    const mp3Source = document.createElement('source');
    mp3Source.src = SONGS[key].src;
    mp3Source.type = 'audio/mpeg';
    const m4aSource = document.createElement('source');
    m4aSource.src = SONGS[key].fallbackSrc;
    m4aSource.type = 'audio/mp4';
    songAudio.append(mp3Source, m4aSource);
    songAudio.dataset.song = key;
    songAudio.load();
  }

  loadLyrics(key);
  if (autoplay) playSong(token);
}
function playSong(token = playToken) {
  if (!currentSong || token !== playToken) return;
  yellowAudio.pause();

  // Calling play() directly from the tab click preserves the browser's user gesture.
  // The browser will wait for the selected file to buffer before playback begins.
  const attempt = songAudio.play();
  if (attempt && typeof attempt.catch === 'function') {
    attempt.catch((error) => {
      if (token !== playToken) return;
      cdWrap.classList.remove('playing');
      if (!error || (error.name !== 'AbortError' && error.name !== 'NotAllowedError')) {
        console.error('Song playback failed:', error);
      }
    });
  }
}
function stopSong() {
  playToken++;
  songAudio.pause();
  cdWrap.classList.remove('playing');
}
songAudio.addEventListener('play', () => { yellowAudio.pause(); cdWrap.classList.add('playing'); });
songAudio.addEventListener('pause', () => { cdWrap.classList.remove('playing'); updateSound(); });
songAudio.addEventListener('ended', () => { cdWrap.classList.remove('playing'); updateSound(); });
songAudio.addEventListener('error', () => { cdWrap.classList.remove('playing'); console.error('Could not load song:', songAudio.currentSrc || songAudio.src); });
songAudio.addEventListener('timeupdate', () => { if (liricle) liricle.sync(songAudio.currentTime); });
songAudio.addEventListener('seeked', () => { if (liricle) liricle.sync(songAudio.currentTime); });

// 6. Object 01 lighting: the lamp glow follows your finger or cursor over the picture.
archiveEl.inert = true; storyEl.inert = true;

loadLetters().then(renderLetters);
