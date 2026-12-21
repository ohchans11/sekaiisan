{
// ===== 記録：この端末（localStorage）と claude.ai のアカウント（db）の両方に保存 =====
const PFX = 'sekaishi-';
const MEM = {};
try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PFX)) MEM[k] = localStorage.getItem(k); } } catch (e) {}
let CLOUD = null, CLOUD_TIMER = null, CLOUD_READY = false;
const ls = {
  get(k) { return Object.prototype.hasOwnProperty.call(MEM, k) ? MEM[k] : null; },
  set(k, v) { MEM[k] = v; try { localStorage.setItem(k, v); } catch (e) {} if (CLOUD && CLOUD_READY) { clearTimeout(CLOUD_TIMER); CLOUD_TIMER = setTimeout(pushCloud, 1200); } },
};
async function pushCloud() { if (!CLOUD) return; const kv = {}; for (const k in MEM) if (k.startsWith(PFX) && MEM[k] != null) kv[k] = MEM[k]; try { await CLOUD.set({ kv, t: Date.now() }); } catch (e) {} }

const DAY = 86400000, INT = [1, 3, 7, 14, 30], SESSION = 9;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
let srs = {};
const loadSrs = () => { try { srs = JSON.parse(ls.get(PFX + 'srs') || 'null') || {}; } catch (e) { srs = {}; } };
const saveSrs = () => ls.set(PFX + 'srs', JSON.stringify(srs));
// 以前の版の記録（正誤）を引き継ぐ
const migrateOld = qs => { let n = 0; const t = today(); for (const [id, r] of Object.entries(qs || {})) if (!srs[id]) { srs[id] = r.last ? { b: 1, d: t + DAY } : { b: 0, d: t, w: r.t || Date.now() }; n++; } return n; };
loadSrs();
if (!ls.get(PFX + 'migrated')) { try { const o = JSON.parse(localStorage.getItem('mundi-prog-v1') || 'null'); if (o && o.q && migrateOld(o.q)) saveSrs(); } catch (e) {} ls.set(PFX + 'migrated', '1'); }

(async () => { try {
  if (!window.claude || !window.claude.use) return;
  const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
  if (!db || !user) return;
  const id = await user.id(); if (!id) return;
  CLOUD = db.doc('data/users/' + id + '/lists/state/note');
  const snap = await CLOUD.get();
  const remote = (snap.exists && snap.data() && snap.data().kv) || null;
  if (remote && Object.keys(remote).length) {
    for (const k in remote) { MEM[k] = remote[k]; try { localStorage.setItem(k, remote[k]); } catch (e) {} }
    loadSrs();
  } else {
    // 以前の版がアカウントに残した正誤の記録を引き継ぐ
    try { const old = await db.collection('data/users/' + id).get(); const q = {}; old.docs.forEach(d => { if (d.id[0] === 'q') q[d.id.slice(1)] = d.data(); }); if (migrateOld(q)) saveSrs(); } catch (e) {}
  }
  CLOUD_READY = true; pushCloud();
  $('sync').textContent = 'Claudeのアカウントにも保存しています（パソコンとスマホで共通）';
  if (idx.length) { restoreView(); render(); }
} catch (e) {} })();
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveSess(); if (CLOUD && CLOUD_READY) { clearTimeout(CLOUD_TIMER); pushCloud(); } } });

// ===== 共通 =====
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const strip = s => String(s).replace(/<[^>]+>/g, '');
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const SETN = { check: '確認問題', center: 'センター試験レベル', kj: '語句記述', kako: '過去問' };
const MARK = { check: ['A', 'B', 'C', 'D'], center: ['①', '②', '③', '④'], kako: ['①', '②', '③', '④'] };
const TABN = { board: '板書', read: '要点', ichi: '一問一答', quiz: '問題演習', past: '過去問', ws: 'プリント' };
const isRun = () => tab === 'ichi' || tab === 'quiz' || tab === 'past';
// ===== 過去問（センター・共通テスト本試験）=====
let PAST = [], PASTMAP = {};
const setPast = a => { PAST = a || []; PASTMAP = {}; PAST.forEach(x => PASTMAP[x.id] = x); };
let pby = ls.get(PFX + 'pby') || 'year', pyear = ls.get(PFX + 'pyear') || '2020';
const pastYears = () => [...new Set(PAST.map(x => x.y))].sort((a, b) => a - b);
const pkey = () => pby === 'year' ? 'y' + pyear : pby + (pby === 'wa' ? (deck === 'all' ? 'all' : eps[deck].wa) : deck);
const pastItems = () => {
  if (pby === 'year') return PAST.filter(x => String(x.y) === String(pyear));
  if (pby === 'wa') { const ws = new Set(nums().map(n => eps[n].wa)); return PAST.filter(x => ws.has(x.ep)); }
  const vs = new Set(nums().map(Number)); return PAST.filter(x => (x.v || []).some(v => vs.has(v)));
};
const shortEx = x => /センター/.test(x.ex_) ? 'センター' : (/探究/.test(x.ex_) ? '共テ 世界史探究' : '共テ 世界史B');

let idx = [], eps = {};
let deck = ls.get(PFX + 'deck') || null, tab = ls.get(PFX + 'tab') || 'ichi', qset = ls.get(PFX + 'qset') || 'all', fmt = ls.get(PFX + 'fmt') || 'mc';
let mode = 'm3', queue = [], sessOk = 0, sessNg = 0, sessList = [], revealed = false;
const restoreView = () => { const d = ls.get(PFX + 'deck'); if (d && (d === 'all' || eps[d])) deck = d; tab = ls.get(PFX + 'tab') || tab; qset = ls.get(PFX + 'qset') || qset; fmt = ls.get(PFX + 'fmt') || fmt; };
const nums = () => deck === 'all' ? idx.map(e => e.num) : [deck];
const items = () => {
  if (tab === 'past') return pastItems().map(x => ({ ...x, kind: 'past' }));
  if (tab === 'ichi') return nums().flatMap(n => eps[n].cards.map(c => ({ ...c, num: n, kind: 'ichi' })));
  return nums().flatMap(n => eps[n].questions.filter(q => qset === 'all' || q.set === qset).map(q => ({ ...q, num: n, kind: 'quiz' })));
};
const scope = () => tab === 'past' ? 'past|' + pkey() : deck + '|' + tab + '|' + (tab === 'quiz' ? qset : '');
const saveSess = () => { if (isRun()) ls.set(PFX + 'sess-' + scope(), JSON.stringify({ mode, queue, sessOk, sessNg, sessList })); };
const loadSess = () => { try { return JSON.parse(ls.get(PFX + 'sess-' + scope()) || 'null'); } catch (e) { return null; } };
const saveView = () => { ls.set(PFX + 'deck', deck); ls.set(PFX + 'tab', tab); ls.set(PFX + 'qset', qset); };

// ===== 上の帯：回・学習のしかた・問題の種類 =====
function drawBars() {
  $('decks').innerHTML = idx.map(e => `<button data-deck="${e.num}" aria-pressed="${deck === e.num}">${e.num}<br>${esc(e.title)}</button>`).join('') +
    (idx.length > 1 ? `<button data-deck="all" aria-pressed="${deck === 'all'}">全範囲<br>まとめて</button>` : '');
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  const isQ = isRun() && !(tab === 'past' && pastLocked());
  $('runs').hidden = !isQ; $('footq').hidden = !isQ; $('reset').hidden = !isQ;
  $('fmts').hidden = tab !== 'ichi';
  $('sets').hidden = tab !== 'quiz';
  $('psets').hidden = tab !== 'past' || pastLocked();
  if (tab === 'past' && !pastLocked()) {
    const e1 = deck === 'all' ? null : eps[deck];
    $('pby').innerHTML = [['year', '年度別'], ['wa', e1 ? '第' + e1.wa + '話の範囲' : '話の範囲'], ['v', deck === 'all' ? 'まとめた講' : 'この講（' + deck + '）']].map(([k, v]) => `<button data-pby="${k}" aria-pressed="${pby === k}">${v}</button>`).join('');
    $('pyrs').hidden = pby !== 'year';
    if (pby === 'year') $('pyrs').innerHTML = pastYears().map(y => { const x = PAST.find(q => q.y === y); return `<button data-pyear="${y}" aria-pressed="${String(y) === String(pyear)}">${y}<small>${x.uv ? '要点のみ' : /センター/.test(x.ex_) ? 'センター' : '共通テスト'}</small></button>`; }).join('');
  }
  if (tab === 'quiz') {
    const qs = nums().flatMap(n => eps[n].questions);
    const has = k => qs.some(q => q.set === k);
    $('sets').innerHTML = (SECRET && !UNLOCKED ? '' : '') + [['all', 'すべて'], ...Object.entries(SETN).filter(([k]) => has(k))].map(([k, v]) => [k, v.replace('試験レベル', '')]).map(([k, v]) => `<button data-set="${k}" aria-pressed="${qset === k}">${v}</button>`).join('') + (SECRET && !UNLOCKED ? '<button data-unlock="1">🔒 過去問</button>' : '');
  }
  $('fMc').setAttribute('aria-pressed', fmt === 'mc'); $('fQa').setAttribute('aria-pressed', fmt === 'qa');
  const e = idx.find(x => x.num === deck);
  const one = deck === 'all' ? null : idx.find(x => x.num === deck);
  $('deckRow').hidden = tab === 'board' || (tab === 'past' && pby === 'year'); document.querySelector('.bar').hidden = !isRun();
  if (one && one.yt) { $('yt').hidden = false; $('yt').href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(one.yt); } else $('yt').hidden = true;
  const hasWs = nums().some(n => eps[n].ws) || (SECRET && !UNLOCKED);
  $('tabws').hidden = !hasWs;
  if (!hasWs && tab === 'ws') tab = 'board';
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  $('sub').textContent = deck === 'all' ? 'まとめ済みの' + idx.length + '講を合わせて' : '第' + e.wa + '話 ' + e.chap;
  $('dTitle').textContent = deck === 'all' ? '全範囲まとめて' : e.num + '　' + e.title;
  updateScore();
}
function updateScore() {
  const it = isRun() ? items() : nums().flatMap(n => [...eps[n].cards, ...eps[n].questions]);
  const k = it.filter(x => srs[x.id] && srs[x.id].b > 0).length, N = it.length;
  $('known').textContent = k; $('total').textContent = N; $('barfill').style.width = (N ? k / N * 100 : 0) + '%';
  if (isRun()) {
    $('mDue').textContent = '復習 ' + it.filter(x => srs[x.id] && srs[x.id].d <= today()).length + '問';
    $('mAll').textContent = '全' + N + '問（順）';
    ['m3', 'mDue', 'mAll'].forEach(b => $(b).setAttribute('aria-pressed', ({ m3: 'm3', mDue: 'due', mAll: 'all' })[b] === mode));
  }
}

// ===== 出題の組み立て（世界遺産アプリと同じ：新しい問題の間に、間違えた問題と復習を混ぜる） =====
function build3(list) {
  const t = today();
  const wrong = list.filter(x => srs[x.id] && srs[x.id].b === 0).sort((a, b) => (b.star || 0) - (a.star || 0) || (srs[a.id].w || 0) - (srs[b.id].w || 0));
  const due = shuffle(list.filter(x => srs[x.id] && srs[x.id].b > 0 && srs[x.id].d <= t));
  const fresh = list.filter(x => !srs[x.id]);
  const take = (arr, n) => arr.splice(0, Math.max(0, n));
  const w = take(wrong, 3), d = take(due, 2), f = take(fresh, SESSION - w.length - d.length);
  let extra = []; const have = () => w.length + d.length + f.length + extra.length;
  if (have() < SESSION) extra = extra.concat(take(wrong, SESSION - have()));
  if (have() < SESSION) extra = extra.concat(take(due, SESSION - have()));
  const rev = shuffle(w.concat(d, extra)), out = [];
  while (f.length || rev.length) { if (f.length) out.push(f.shift()); if (f.length) out.push(f.shift()); if (rev.length) out.push(rev.shift()); }
  return out.map(x => x.id);
}
function start(m) {
  mode = m; const list = items();
  if (m === 'm3') queue = build3(list);
  else if (m === 'due') queue = shuffle(list.filter(x => srs[x.id] && srs[x.id].d <= today()).map(x => x.id));
  else queue = list.map(x => x.id);
  sessOk = 0; sessNg = 0; sessList = []; saveSess(); updateScore(); renderRun();
}
function openRun() {
  const ss = loadSess(), ids = new Set(items().map(x => x.id));
  if (ss && Array.isArray(ss.queue) && ss.queue.length) {
    mode = ss.mode || 'm3'; queue = ss.queue.filter(i => ids.has(i)); sessOk = ss.sessOk || 0; sessNg = ss.sessNg || 0; sessList = ss.sessList || [];
    if (queue.length) { updateScore(); renderRun(); return; }
  }
  start(tab === 'past' && pby === 'year' ? 'all' : 'm3');
}
const byId = id => {
  if (id[0] === 'P') { const x = PASTMAP[id]; return x ? { ...x, kind: 'past' } : null; } const n = id.slice(0, 3), e = eps[n]; if (!e) return null; const c = e.cards.find(x => x.id === id); if (c) return { ...c, num: n, kind: 'ichi' }; const q = e.questions.find(x => x.id === id); return q ? { ...q, num: n, kind: 'quiz' } : null; };

// 一問一答の4択：ほかの問題の答えから、形の似たものを選ぶ
function choices(c) {
  const ans = c.b, core = x => x.replace(/（[^）]*）/g, '');
  if (c.d && c.d.length >= 3) { const opts = shuffle([ans].concat(c.d.slice(0, 3))); return { opts, corr: opts.indexOf(ans) }; }
  const kind = t => /[0-9０-９]/.test(t) ? 'num' : ((t.match(/[ァ-ヶー]/g) || []).length > t.length * 0.5 ? 'kata' : 'kanji');
  const A = core(ans), pool = [], seen = new Set([A]);
  shuffle(idx.flatMap(e => eps[e.num] ? eps[e.num].cards.map(x => ({ ...x, num: e.num })) : [])).forEach(x => {
    const k = core(x.b); if (seen.has(k) || k.includes(A) || A.includes(k)) return;
    let sc = x.num === c.num ? 2 : 0;
    sc += Math.min(A.length, k.length) / Math.max(A.length, k.length) * 2;
    let suf = 0; while (suf < 3 && suf < A.length && suf < k.length && A[A.length - 1 - suf] === k[k.length - 1 - suf]) suf++; sc += suf * 2.5;
    sc += kind(A) === kind(k) ? 4 : -3;
    if (c.k) sc += x.k === c.k ? 100 : (x.d ? -200 : -50);   // 同じ種類の答え（地域なら地域）から選ぶ
    pool.push([sc, x.b]); seen.add(k);
  });
  pool.sort((x, y) => y[0] - x[0]);
  const opts = shuffle([ans].concat(pool.slice(0, 3).map(x => x[1])));
  return { opts, corr: opts.indexOf(ans) };
}
function nextInfo() { const t = today(); let tm = 0, wk = 0; items().forEach(x => { const s = srs[x.id]; if (s) { if (s.d <= t + DAY) tm++; if (s.d <= t + 7 * DAY) wk++; } }); return `明日の復習：${tm}問　／　1週間以内：${wk}問`; }
function reviewList() {
  if (!sessList.length) return '';
  return `<div class="rev"><h3>今回の${sessList.length}問のふりかえり</h3><ol>${sessList.map(([id, ok]) => { const c = byId(id); if (!c) return '';
    if (c.kind === 'past') return `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${c.y}年 ${shortEx(c)} 第${c.dai}問 問${c.q}　${esc(c.th || '')}</div><div class="ra">${c.uv ? '' : '正解：' + (c.a == null ? '未確認' : c.a + 1) + '　'}${esc(c.tp || '')}</div></li>`;
    return c.kind === 'ichi'
      ? `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${c.f}</div><div class="ra">答え：${esc(c.b)}${c.y ? '（' + esc(c.y) + '）' : ''}</div></li>`
      : c.set === 'kj' ? `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${esc(c.q)}</div><div class="ra">答え：${esc(c.a)}</div><div class="rt">${esc(c.ex)}</div></li>`
      : `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${esc(c.q)}</div><div class="ra">答え：${MARK[c.set][c.ans]}　${esc(c.ch[c.ans])}</div><div class="rt">${esc(c.ex)}</div></li>`; }).join('')}</ol></div>`;
}
function renderRun() {
  revealed = false; const st = $('stage');
  if (!queue.length) {
    ls.set(PFX + 'sess-' + scope(), 'null');
    if (mode === 'm3') {
      const it = items(), fresh = it.filter(x => !srs[x.id]).length, wrong = it.filter(x => srs[x.id] && srs[x.id].b === 0).length;
      st.innerHTML = `<div class="end"><h2>3分おつかれさま</h2><div class="big">${sessOk}<span style="font-size:20px"> 問 ${tab === 'quiz' ? '正解' : '覚えた'}</span></div><p>もう一度：${sessNg}問（次の3分で出てきます）</p><p class="next">まだ出ていない問題：${fresh}問　／　間違えたままの問題：${wrong}問</p><div class="actions"><button class="btn reveal" id="next3">▶ 次の3分</button></div>${reviewList()}</div>`;
      $('next3').onclick = () => start('m3'); updateScore(); return;
    }
    const done = mode === 'due' && sessOk === 0 && sessNg === 0;
    st.innerHTML = `<div class="end">${done ? '<h2>今日の復習は終わっています</h2><p>次に出てくるのは、忘れかけたころです。</p>' : `<h2>おしまい</h2><div class="big">${sessOk}<span style="font-size:20px"> 問</span></div><p>今回「${tab === 'quiz' ? '正解' : '覚えた'}」の問題数</p>`}
      <p class="next">${nextInfo()}</p><div class="actions"><button class="btn ng" id="restart">全${items().length}問をもう一度解く</button></div>${reviewList()}</div>`;
    $('restart').onclick = () => start('all'); updateScore(); return;
  }
  const c = byId(queue[0]); if (!c) { queue.shift(); return renderRun(); }
  const s = srs[c.id], stage = !s ? 'はじめて' : (s.b > 0 ? '復習' + s.b + '回目' : 'もう一度');
  const where = deck === 'all' ? `<span class="badge">${c.num} ${esc(eps[c.num].title)}</span>` : '';
  const cnt = `<span class="count">${stage}　${mode === 'm3' ? 'あと' : '残り'} ${queue.length} 問</span>`;
  if (c.kind === 'ichi') {
    st.innerHTML = `<div class="meta"><span class="site">問${c.no}</span><span class="star" title="頻出度">${'★'.repeat(c.star)}${'☆'.repeat(5 - c.star)}</span>${where}${cnt}</div>
      <p class="q">${c.f}</p><div class="ans" id="ans"><div class="a">${c.b}</div>${c.y ? `<p class="y">${esc(c.y)}</p>` : ''}${c.x ? `<p class="ex"><b>解説</b>　${c.x}</p>` : ''}${noteBtn(c)}</div>
      <div class="actions" id="act"><button class="btn reveal" id="rv">答えを見る</button></div>`;
    if (fmt === 'mc') { mc(null, null, c); bindNote(c); return; }
    $('rv').onclick = reveal; bindNote(c); return;
  }
  if (c.kind === 'past') return renderPast(c, cnt);
  if (c.set === 'kj') return renderKj(c, cnt, where);
  st.innerHTML = `<div class="meta"><span class="site">${SETN[c.set]}</span>${c.src ? `<span class="badge kako">${esc(c.src)}</span>` : ''}${where}${cnt}</div>
    <p class="q">${esc(c.q.replace(/\u3000([a-c])\u3000/g, '\n$1　'))}</p>
    <div class="ans" id="ans"><p class="ex"><b>解説</b>　${esc(c.ex)}</p>${noteBtn(c)}</div><div class="actions" id="act"></div>`;
  mc(c.ch.map(esc), c.ans, c); bindNote(c);
}
// 問題文の最後の「1 …」「2 …」を選択肢として取り出す（取り出せないときは番号だけのボタン）
function splitPast(c) {
  const L = c.t.split('\n'), n = c.n || 4;
  for (let s = 0; s < L.length; s++) {
    if (!/^1\s/.test(L[s])) continue;
    const rest = L.slice(s);
    if (rest.length !== n || !rest.every((l, k) => new RegExp('^' + (k + 1) + '\\s').test(l))) continue;
    return { stem: L.slice(0, s).join('\n'), ch: rest.map((l, k) => l.replace(new RegExp('^' + (k + 1) + '\\s+'), '')) };
  }
  return { stem: c.t, ch: Array.from({ length: n }, (_, k) => '') };
}
// 語句記述：書いて答え合わせ、または思い浮かべてから答えを見る
const kjNorm = x => String(x).normalize('NFKC').replace(/[\s・=＝ー－\-（）()「」]/g, '').replace(/[\u3041-\u3096]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60)).toLowerCase();
function renderKj(c, cnt, where) {
  $('stage').innerHTML = `<div class="meta"><span class="site">語句記述 問${c.no}</span>${where}${cnt}</div>
    <p class="q">${esc(c.q)}</p>
    <form id="kjf" autocomplete="off"><input id="kjin" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="答えを書く（書かずに思い浮かべるだけでもOK）" aria-label="答え" class="kjin"></form>
    <div class="verdict" id="kjv"></div>
    <div class="ans" id="ans"><div class="a">${esc(c.a)}</div>${c.ex ? `<p class="ex"><b>解説</b>　${esc(c.ex)}</p>` : ''}${noteBtn(c)}</div>
    <div class="actions" id="act"><button class="btn reveal" id="kjgo">答え合わせ</button></div>`;
  bindNote(c);
  const go = () => {
    if (revealed) return; const v = $('kjin').value.trim();
    if (!v) { reveal(); $('kjin').disabled = true; return; }
    revealed = true; $('kjin').disabled = true; $('kjin').blur();
    const ok = [c.a, ...(c.alt || [])].some(x => kjNorm(x) === kjNorm(v));
    $('kjv').className = 'verdict ' + (ok ? 'ok' : 'ng'); $('kjv').textContent = ok ? '○ 正解' : '✕ 答えと違います（字の違いを確かめてください）';
    $('ans').classList.add('show');
    const act = $('act'); act.className = 'actions two';
    act.innerHTML = ok ? '<button class="btn reveal" id="nx" style="grid-column:1/-1">次へ</button>' : '<button class="btn ng" id="nx">もう一度出す</button><button class="btn ok" id="kjok">合っていた</button>';
    $('nx').onclick = () => mark(ok); if ($('kjok')) $('kjok').onclick = () => mark(true);
  };
  $('kjf').onsubmit = e => { e.preventDefault(); go(); };
  $('kjgo').onclick = go;
}
function renderPast(c, cnt) {
  const st = $('stage');
  if (c.pgs && c.a != null) return renderPastPages(c, cnt);
  const meta = `<div class="meta"><span class="site">${c.y}年 ${esc(shortEx(c))}</span><span class="badge kako">第${c.dai}問 問${c.q}</span>${c.fig && c.full ? '<span class="badge">図・資料あり</span>' : ''}${cnt}</div>
    <p class="pth">${esc(c.th || '')}</p>`;
  if (!c.full || c.a == null) {
    st.innerHTML = meta + (c.full ? `<p class="q pre">${esc(c.t)}</p>` : `<p class="q">「${esc(c.th || '')}」の大問で、この設問は何を問うたか？</p><p class="sm">この年度は、公式サイトでの公開が終わっていて問題文がありません。出題された内容の要点だけ確認できます。</p>`) +
      `<div class="ans" id="ans">${c.full ? '' : `<div class="a" style="font-size:1.05em">${esc(c.tp || '')}</div>`}${c.uv ? '' : c.a != null ? `<p class="y">正解 ${c.a + 1}</p>` : '<p class="sm">正解のデータが確認できていない問題です。</p>'}${c.e ? `<p class="ex pre"><b>解説</b>\n${esc(c.e)}</p>` : ''}</div>
      <div class="actions" id="act"><button class="btn reveal" id="rv">答えを見る</button></div>`;
    $('rv').onclick = reveal; return;
  }
  const sp = splitPast(c); c.chx = sp.ch;
  const im = c.img || '';
  st.innerHTML = meta + (im ? `<figure class="pfig"><img ${pimg(im)} alt="${c.y}年 第${c.dai}問 問${c.q}の問題（原本）" data-zoom></figure><p class="sm figno">図をタップすると大きく表示します。</p>${/-[A-Z]\.png$/.test(c.img) ? `<p class="q pre">${esc(sp.stem)}</p>` : ''}` : `<p class="q pre">${esc(sp.stem)}</p>${c.fig ? '<p class="sm figno">※この問題には地図・図・資料があります（アプリでは省略）。文章だけで解ける選択肢もあります。</p>' : ''}`) + `
    <div class="ans" id="ans"><p class="ex pre"><b>解説</b>\n${esc(c.e || '解説はまだありません。')}</p></div><div class="actions" id="act"></div>`;
  fillSec(st);
  mc(sp.ch.map(x => esc(x) || '　'), c.a, c);
}
// 共通テスト（2024〜）：原本ページの画像を読み、下の番号ボタンで答える
let lastLead = null;
function renderPastPages(c, cnt) {
  const st = $('stage'), M = '①②③④⑤⑥⑦⑧⑨', big = ls.get(PFX + 'ppbig') === '1';
  const lead = c.pgs[0][0], cont = lastLead === lead; lastLead = lead;
  const qi = c.qi == null ? c.pgs.length - 1 : c.qi;
  st.innerHTML = `<div class="meta"><span class="site">${c.y}年 ${esc(shortEx(c))}</span><span class="badge kako">第${c.dai}問 問${c.q}</span>${cnt}</div>
    <p class="pth">${esc(c.th || '')}</p>
    ${c.om ? '<p class="sm figno">※公開されている原本で、資料や図の一部が著作権の都合により「省略」になっています。解けないときは「？」で答えを確認してください。</p>' : ''}
    <div class="wsbar ppbar"><button id="ppbig">${big ? '元の大きさ' : 'もっと大きく'}</button><span>原本のページ（${c.pgs.length}枚）です。${c.pgs.length > 1 ? '資料から問' + c.q + 'まで順に並んでいます。' : ''}${c.qy != null ? '赤い点線が問' + c.q + 'の始まりです。' : ''}</span></div>
    <div class="wsw ppw${big ? ' big' : ''}" id="ppw"><div class="pp">${c.pgs.map((p, k) => `<div class="ppg"${k === qi ? ' id="ppq"' : ''}><img ${pimg(p[0])} width="${p[1]}" height="${p[2]}" alt="${c.y}年 原本 ${k + 1}枚目">${k === qi && c.qy != null ? `<i class="ppm" style="top:${(c.qy * 100).toFixed(2)}%"></i>` : ''}</div>`).join('')}</div></div>
    <div class="pans" id="pans"><span class="pl">問${c.q}</span>${Array.from({ length: c.n }, (_, k) => `<button class="pk" data-k="${k}">${M[k]}</button>`).join('')}<button class="pk idk" data-k="-1" aria-label="わからない（答えを見る）">？</button></div>`;
  fillSec(st);
  $('ppbig').onclick = () => { const on = $('ppw').classList.toggle('big'); ls.set(PFX + 'ppbig', on ? '1' : '0'); $('ppbig').textContent = on ? '元の大きさ' : 'もっと大きく'; };
  const bar = $('pans');
  const pick = k => {
    if (revealed) return; revealed = true;
    const ok = k === c.a || (c.alt != null && k === c.alt);
    const right = M[c.a] + (c.alt != null ? ' または ' + M[c.alt] : '');
    bar.className = 'pans done ' + (ok ? 'ok' : 'ng');
    bar.innerHTML = `<div class="pv"><b>${ok ? '○ 正解　' + right : (k < 0 ? '正解は ' : '✕ 正解は ') + right + (k >= 0 ? '（選んだ答え ' + M[k] + '）' : '')}</b>${c.an ? `<small>${esc(c.an)}</small>` : ''}${c.tp ? `<small>内容：${esc(c.tp)}</small>` : ''}</div><button class="btn reveal" id="nx">次へ</button>`;
    $('nx').onclick = () => mark(ok); $('nx').focus({ preventScroll: true });
  };
  bar.querySelectorAll('.pk').forEach(b => b.onclick = () => pick(+b.dataset.k));
  // 同じ資料の続きの問題は、設問の位置から表示する（新しい資料は上から読む）
  if (cont) setTimeout(() => { const el = st.querySelector('.ppm') || $('ppq'); if (!el || !el.isConnected) return;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - document.querySelector('.safetop').offsetHeight - 70) }); }, 80);
}
function mc(opts, corr, c) {
  if (c.kind === 'ichi') { const ch = choices(c); opts = ch.opts.map(esc); corr = ch.corr; }
  const marks = c.kind === 'quiz' ? MARK[c.set] : opts.map((_, k) => String(k + 1));
  const box = document.createElement('div'); box.className = 'opts4';
  box.innerHTML = opts.map((o, k) => `<button class="opt4" data-k="${k}"><span class="no">${marks[k]}</span><span>${o}</span></button>`).join('');
  $('ans').before(box);
  const verdict = document.createElement('div'); verdict.className = 'verdict'; $('ans').before(verdict);
  $('act').innerHTML = c.kind !== 'ichi' ? '<button class="btn ng" id="idk">わからない（答えを見る）</button>' : '';
  const pick = k => {
    if (revealed) return; revealed = true; const ok = k === corr || (c.alt != null && k === c.alt);
    box.querySelectorAll('.opt4').forEach((x, m) => { x.disabled = true; if (m === corr || (c.alt != null && m === c.alt)) x.classList.add('right'); else if (m === k) x.classList.add('wrong'); });
    verdict.textContent = (ok ? '○ 正解' : '✕ ざんねん　正解は ' + marks[corr] + (c.kind === 'past' && c.chx && c.chx[corr] ? '　' + c.chx[corr] : '')) + (c.an ? '\n※' + c.an : ''); verdict.className = 'verdict ' + (ok ? 'ok' : 'ng');
    $('ans').classList.add('show');
    $('act').className = 'actions'; $('act').innerHTML = '<button class="btn reveal" id="nx">次へ</button>';
    $('nx').onclick = () => mark(ok); $('nx').focus({ preventScroll: true });
  };
  box.querySelectorAll('.opt4').forEach(b => b.onclick = () => pick(+b.dataset.k));
  if ($('idk')) $('idk').onclick = () => pick(-1);
}
function reveal() {
  if (revealed) return; revealed = true; $('ans').classList.add('show');
  const act = $('act'); act.className = 'actions two';
  act.innerHTML = '<button class="btn ng" id="ng">もう一度出す</button><button class="btn ok" id="ok">覚えた</button>';
  $('ng').onclick = () => mark(false); $('ok').onclick = () => mark(true);
}
function mark(ok) {
  const id = queue.shift(), t = today();
  sessList.push([id, ok ? 1 : 0]);
  if (ok) { const b = Math.min(((srs[id] && srs[id].b) || 0) + 1, INT.length); srs[id] = { b, d: t + INT[b - 1] * DAY }; sessOk++; }
  else { sessNg++; if (mode === 'm3') srs[id] = { b: 0, d: t, w: Date.now() }; else { srs[id] = { b: 0, d: t + DAY, w: Date.now() }; queue.splice(Math.min(3, queue.length), 0, id); } }
  saveSrs(); saveSess(); updateScore(); renderRun(); window.scrollTo({ top: 0 });
}


// ===== 問題 → ノート（要点のその部分と板書）=====
const unesc = s => { const t = document.createElement('textarea'); t.innerHTML = strip(String(s).replace(/<rt>.*?<\/rt>/g, '')); return t.value; };
function chunks(num) {
  const sec = (eps[num].sections || []).find(s => /要点整理/.test(s.title)); if (!sec) return [];
  const out = []; let cur = null;
  for (const b of sec.blocks) { if (b.t === 'h2' || !cur) { cur = { title: b.t === 'h2' ? strip(b.h) : sec.title, bs: [] }; out.push(cur); } cur.bs.push(b); }
  out.forEach(ch => ch.text = ch.bs.map(b => unesc(b.h || (b.rows ? b.rows.flat().join(' ') : '') || b.cap || '')).join(' '));
  return out;
}
function noteKeys(c) { return (c.kind === 'ichi' ? [unesc(c.b)] : c.set === 'kj' ? [c.a] : [c.ch[c.ans]]).map(x => x.replace(/[（(].*?[）)]/g, '').trim()).filter(x => x.length >= 2); }
function noteFor(c) {
  const num = c.num, cs = chunks(num); if (!cs.length) return null;
  const keys = noteKeys(c), qtext = (c.kind === 'ichi' ? unesc(c.f) : c.q) + ' ' + keys.join(' ');
  const bg = new Set(); for (let i = 0; i < qtext.length - 1; i++) { const g = qtext.slice(i, i + 2); if (!/[\s、。，．・「」（）()？?]/.test(g)) bg.add(g); }
  let best = 0, bs = -1;
  cs.forEach((ch, k) => { let sc = 0; bg.forEach(g => { if (ch.text.includes(g)) sc++; }); keys.forEach(x => { if (ch.text.includes(x)) sc += 100; }); if (ch.title === cs[0].title && k === 0) sc -= 5; if (sc > bs) { bs = sc; best = k; } });
  return { num, k: best, title: cs[best].title, keys };
}
function noteBtn(c) { const n = noteFor(c); return n ? `<button class="tonote" id="tonote">📖 ノートで「${esc(n.title.replace(/^\d+[．.]\s*/, ''))}」を見る</button>` : ''; }
function bindNote(c) { const b = $('tonote'); if (b) b.onclick = () => openNote(c); }
function hl(html, keys) {
  if (!keys.length) return html;
  const re = new RegExp('(' + keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g');
  return html.split(/(<[^>]+>)/).map(p => p.startsWith('<') ? p : p.replace(re, '<mark>$1</mark>')).join('');
}
function openNote(c) {
  const n = noteFor(c); if (!n) return; const sh = $('sheet'), y = window.scrollY;
  const ch = chunks(n.num)[n.k];
  const show = v => {
    $('sheetIn').innerHTML = `<div class="sb"><button data-v="yo" aria-pressed="${v === 'yo'}">要点</button><button data-v="bd" aria-pressed="${v === 'bd'}">板書</button></div>` +
      (v === 'yo' ? `<div class="card read"><p class="sm" style="margin:0 0 4px">${n.num} ${esc(eps[n.num].title)}　① 要点整理</p>${hl(blocks(n.num, ch.bs.map(b => b.t === 'h2' ? { ...b, t: 'h3' } : b)), n.keys)}</div>`
        : `<div class="card read">${eps[n.num].boards.map((b, i) => `<figure><img src="img/${n.num}/${b}" alt="${n.num} 板書${i + 1}" data-zoom></figure>`).join('')}<p class="note">板書をタップすると大きく表示します。</p></div>`);
    $('sheetIn').querySelectorAll('[data-v]').forEach(b => b.onclick = () => { show(b.dataset.v); sh.scrollTop = 0; });
  };
  show('yo'); sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('sheetBack').onclick = () => { sh.classList.remove('on'); document.body.style.overflow = ''; window.scrollTo({ top: y }); };
}


// ===== 全200本の一覧（教材がまだない回も YouTube へ）=====
let LIST = null;
async function openList() {
  if (!LIST) { try { LIST = await (await fetch('data/list.json')).json(); } catch (e) { LIST = []; } }
  const sh = $('sheet'), y = window.scrollY, cur = deck === 'all' ? null : deck;
  const was = [...new Set(LIST.map(x => x.wa))];
  const chapOf = w => { const e = idx.find(x => x.wa === w && x.chap) || LIST.find(x => x.wa === w && x.chap); return e ? e.chap : ''; };
  const yt = x => x.yt ? `<a class="ytb" href="https://www.youtube.com/watch?v=${encodeURIComponent(x.yt)}" target="_blank" rel="noopener" aria-label="${x.num} の動画をYouTubeで開く"><svg viewBox="0 0 28 20"><rect width="28" height="20" rx="5"/><path d="M11 5.5v9l8-4.5z"/></svg></a>` : '';
  const groups = []; for (let i = 0; i < was.length; i += 5) groups.push(was.slice(i, i + 5));
  $('sheetIn').innerHTML = `<div class="lsthead"><h3>全${LIST.length}講の一覧</h3><p class="sm">赤いボタンで動画が開きます。緑の題名は、まとめを開きます。</p>
    <div class="lstjump">${groups.map(g => `<button data-jump="${g[0]}">第${g[0]}〜${g[g.length - 1]}話</button>`).join('')}</div></div><div class="lst">${idx.length > 1 ? `<button class="allb" data-open="all" aria-pressed="${deck === 'all'}">全範囲まとめて（まとめ済み${idx.length}講）</button>` : ''}` +
    was.map(w => { const r = LIST.filter(x => x.wa === w), c = chapOf(w);
      return `<section class="wsec" id="wa${w}"><div class="wahw"><h4 class="wah">第${w}話${c ? '　' + esc(c) : ''}<small>${r[0].num}〜${r[r.length - 1].num}</small></h4></div>` +
        r.map(x => `<div class="row${x.num === cur ? ' cur' : ''}${x.has ? ' has' : ''}"><button class="t"${x.has ? ` data-open="${x.num}"` : ' disabled'}><b>${x.num}</b><span>${esc(x.title)}</span>${x.has ? '<i>まとめ</i>' : ''}</button>${yt(x)}</div>`).join('') + '</section>'; }).join('') + '</div>';
  const lh = () => $('sheetIn').style.setProperty('--lsth', ($('sheetIn').querySelector('.lsthead') || { offsetHeight: 0 }).offsetHeight + 'px');
  const close = () => { sh.classList.remove('on'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; };
  $('sheetIn').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { close(); const t = document.querySelector(`[data-deck="${b.dataset.open}"]`); if (t) t.click(); window.scrollTo({ top: 0 }); });
  $('sheetIn').querySelectorAll('[data-jump]').forEach(b => b.onclick = () => { const h = $('wa' + b.dataset.jump); sh.scrollTo({ top: h.offsetTop - $('sheetIn').querySelector('.lsthead').offsetHeight, behavior: 'smooth' }); });
  $('sheetBack').textContent = '▶ もどる'; sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('sheetBack').onclick = () => { close(); window.scrollTo({ top: y }); };
  lh(); const c = $('sheetIn').querySelector('.row.cur'); if (c) c.scrollIntoView({ block: 'center' });
}
$('listBtn').onclick = openList; $('deckBtn').onclick = openList;


// ===== ホーム画面アイコンを自分の画像に（画像は端末の中だけで使い、どこにも送らない）=====
function applyIcon() {
  const u = ls.get(PFX + 'icon'); if (!u) return;
  document.querySelectorAll('link[rel="apple-touch-icon"]').forEach(l => l.remove());
  const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.sizes = '180x180'; l.href = u; document.head.appendChild(l);
}
function openIcon() {
  const sh = $('sheet'), y = window.scrollY;
  const close = () => { sh.classList.remove('on'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; window.scrollTo({ top: y }); };
  $('sheetIn').innerHTML = `<h3 style="margin:4px 0 6px">ホーム画面アイコンの画像</h3>
    <p class="sm" style="margin:0 0 8px">好きな画像を選んで、指で位置を動かし、下のつまみで大きさを合わせてください。画像はこのiPhoneの中だけに保存され、どこにも送られません。</p>
    <div class="croph"><label class="btn reveal" style="display:flex;align-items:center;justify-content:center;flex:1;min-height:44px;cursor:pointer">写真から選ぶ<input type="file" id="icf" accept="image/*" hidden></label></div>
    <div class="crop" id="icc"><canvas id="icv" width="560" height="560"></canvas></div>
    <input type="range" class="cropz" id="icz" min="1" max="4" step="0.01" value="1" aria-label="大きさ">
    <div class="croph"><button id="icd">最初のアイコンに戻す</button><button class="pri" id="ics">この形で決める</button></div>
    <p class="sm" id="icm" style="margin:8px 0 0"></p>`;
  const cv = $('icv'), cx = cv.getContext('2d'); let img = null, z = 1, ox = 0, oy = 0;
  const draw = () => { cx.fillStyle = '#fff'; cx.fillRect(0, 0, 560, 560); if (!img) return; const b = Math.max(560 / img.width, 560 / img.height) * z, w = img.width * b, h = img.height * b;
    ox = Math.min(0, Math.max(560 - w, ox)); oy = Math.min(0, Math.max(560 - h, oy)); cx.drawImage(img, ox, oy, w, h); };
  const cur = ls.get(PFX + 'icon'); if (cur) { const i = new Image(); i.onload = () => { img = i; ox = oy = 0; draw(); }; i.src = cur; }
  $('icf').onchange = e => { const f = e.target.files[0]; if (!f) return; const i = new Image(); i.onload = () => { img = i; z = 1; $('icz').value = 1;
    const b = Math.max(560 / i.width, 560 / i.height); ox = (560 - i.width * b) / 2; oy = (560 - i.height * b) / 2; draw(); }; i.src = URL.createObjectURL(f); };
  $('icz').oninput = e => { const nz = +e.target.value; if (img) { const c = 280, k = nz / z; ox = c - (c - ox) * k; oy = c - (c - oy) * k; } z = nz; draw(); };
  let drag = null; const box = $('icc');
  box.onpointerdown = e => { drag = [e.clientX, e.clientY]; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => { if (!drag) return; ox += (e.clientX - drag[0]) * 2; oy += (e.clientY - drag[1]) * 2; drag = [e.clientX, e.clientY]; draw(); };
  box.onpointerup = box.onpointercancel = () => { drag = null; };
  $('ics').onclick = () => { if (!img) { $('icm').textContent = '先に「写真から選ぶ」で画像を選んでください。'; return; }
    const o = document.createElement('canvas'); o.width = o.height = 180; o.getContext('2d').drawImage(cv, 0, 0, 180, 180);
    ls.set(PFX + 'icon', o.toDataURL('image/png')); applyIcon();
    $('icm').innerHTML = '<b>決めました。</b>このままSafariの共有ボタン →「ホーム画面に追加」を押すと、この画像がアイコンになります。前のアイコンは長押しで削除してください。'; };
  $('icd').onclick = () => { delete MEM[PFX + 'icon']; localStorage.removeItem(PFX + 'icon'); location.reload(); };
  $('sheetBack').textContent = '▶ もどる'; sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden'; $('sheetBack').onclick = close; draw();
}
// ホーム画面から開いたときと Claude の中では出さない（Safari で開いたときだけ）
if (!navigator.standalone && !matchMedia('(display-mode: standalone)').matches && /apple-touch-icon\.png/.test((document.querySelector('link[rel="apple-touch-icon"]') || {}).href || '')) $('iconBtn').hidden = false;
$('iconBtn').onclick = openIcon;
applyIcon();

// ===== 板書・要点 =====
function renderBoard() {
  if (!LIST) { fetch('data/list.json').then(r => r.json()).then(d => { LIST = d; if (tab === 'board') renderBoard(); }).catch(() => { LIST = []; renderBoard(); }); $('stage').innerHTML = '<p class="note">読み込み中です…</p>'; return; }
  // 上：話ごとの一覧（▷で開く・閉じる）、下：選んだ回の板書
  const cur = deck === 'all' ? null : deck, curWa = (LIST.find(x => x.num === cur) || {}).wa;
  let open; try { open = JSON.parse(ls.get(PFX + 'waopen') || 'null'); } catch (e) { open = null; }
  if (!Array.isArray(open)) open = curWa ? [curWa] : [1];
  const was = [...new Set(LIST.map(x => x.wa))];
  const chapOf = w => { const e = idx.find(x => x.wa === w && x.chap) || LIST.find(x => x.wa === w && x.chap); return e ? e.chap : ''; };
  const ytb = x => x.yt ? `<a class="ytb" href="https://www.youtube.com/watch?v=${encodeURIComponent(x.yt)}" target="_blank" rel="noopener" aria-label="${x.num} の動画をYouTubeで開く"><svg viewBox="0 0 28 20"><rect width="28" height="20" rx="5"/><path d="M11 5.5v9l8-4.5z"/></svg></a>` : '';
  const listHtml = `<div class="lst blst">` + was.map(w => { const r = LIST.filter(x => x.wa === w), c = chapOf(w), on = open.includes(w);
      return `<section class="wsec"><div class="wahw"><button class="wah wtog" data-wa="${w}" aria-expanded="${on}"><span><svg class="tri" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>第${w}話${c ? '　' + esc(c) : ''}</span><small>${r[0].num}〜${r[r.length - 1].num}</small></button></div>` +
        (on ? r.map(x => `<div class="row${x.num === cur ? ' cur' : ''}${x.has ? ' has' : ''}"><button class="t"${x.has ? ` data-open="${x.num}"` : ' disabled'}><b>${x.num}</b><span>${esc(x.title)}</span>${x.has ? '<i>まとめ</i>' : ''}</button>${ytb(x)}</div>`).join('') : '') + '</section>'; }).join('') + '</div>';
  const parts = nums().map(n => eps[n].boards.map((b, i) => ({ src: 'img/' + n + '/' + b, alt: n + ' 板書' + (i + 1) }))).flat();
  // 上：今の回のバー（前の回・次の回・動画）→ 黒板 → 下：ほかの回を選ぶ一覧
  const has = idx.map(e => e.num), k = has.indexOf(cur), me = LIST.find(x => x.num === cur);
  const chev = d => `<svg viewBox="0 0 24 24"><path d="${d ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'}"/></svg>`;
  const epbar = deck === 'all' ? `<div class="epbar"><div class="ept"><b>全範囲の板書</b><small>まとめ済みの${idx.length}講</small></div></div>`
    : `<div class="epbar"><button class="epn" data-open="${has[k - 1] || ''}" ${k > 0 ? '' : 'disabled'} aria-label="前の講">${chev(0)}</button><div class="ept"><b>${cur}　${esc(eps[cur].title)}</b><small>第${eps[cur].wa}話 ${esc(eps[cur].chap || '')}</small></div><button class="epn" data-open="${has[k + 1] || ''}" ${k < has.length - 1 ? '' : 'disabled'} aria-label="次の講">${chev(1)}</button>${me ? ytb(me) : ''}</div>`;
  // 上：今の回のバーと黒板（画面の上に固定）　下：話の一覧（ここだけスクロール）
  $('stage').innerHTML = `<div class="bfix"><div class="bfixin">` + epbar + (parts.length ? `<div class="boards" id="boards">${parts.map(p => `<figure><img src="${p.src}" alt="${esc(p.alt)}"></figure>`).join('')}</div>
    <div class="bnav"><button id="bprev" aria-label="前の板書">${chev(0)}</button><span id="bpos">1／${parts.length}</span><button id="bnext" aria-label="次の板書">${chev(1)}</button></div>` : '<p class="note">この講の板書はまだありません。</p>') +
    `</div></div>` + listHtml;
  const keepY = fn => { const y = window.scrollY; fn(); window.scrollTo({ top: y }); };
  // 固定した黒板の高さ（話の見出しを、そのすぐ下に残すため）
  const fx = $('stage').querySelector('.bfix');
  const setH = () => { if (fx.isConnected) document.documentElement.style.setProperty('--bfixh', (getComputedStyle(fx).position === 'sticky' ? fx.offsetHeight : 0) + 'px'); };
  setH(); if (window.ResizeObserver) new ResizeObserver(setH).observe(fx);
  $('stage').querySelectorAll('[data-wa]').forEach(bt => bt.onclick = () => { const w = +bt.dataset.wa; open = open.includes(w) ? open.filter(x => x !== w) : open.concat(w); ls.set(PFX + 'waopen', JSON.stringify(open)); keepY(renderBoard); });
  $('stage').querySelectorAll('[data-open]').forEach(bt => bt.onclick = () => { if (!bt.dataset.open) return; const t = document.querySelector(`[data-deck="${bt.dataset.open}"]`); if (t) keepY(() => t.click()); });
  if (!parts.length) return;
  const bx = $('boards'), pos = () => Math.round(bx.scrollLeft / bx.clientWidth);
  const key = PFX + 'bpos-' + deck;
  bx.addEventListener('scroll', () => { $('bpos').textContent = (pos() + 1) + '／' + parts.length; ls.set(key, String(pos())); });
  const to = i => bx.scrollTo({ left: Math.max(0, Math.min(parts.length - 1, i)) * bx.clientWidth, behavior: 'smooth' });
  $('bprev').onclick = () => to(pos() - 1); $('bnext').onclick = () => to(pos() + 1);
  const p = +ls.get(key) || 0; if (p) requestAnimationFrame(() => { bx.scrollLeft = p * bx.clientWidth; });
}
function blocks(num, bs) {
  let out = '', ul = false;
  for (const b of bs) {
    if (b.t !== 'li' && ul) { out += '</ul>'; ul = false; }
    if (b.t === 'h2' || b.t === 'h3') out += `<h4>${b.h}</h4>`;
    else if (b.t === 'p') out += `<p>${b.h}</p>`;
    else if (b.t === 'note') out += `<p class="sm">${b.h}</p>`;
    else if (b.t === 'li') { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${b.h}</li>`; }
    else if (b.t === 'img' && /^ws_filled/.test(b.src)) out += wsf(`img/${num}/${b.src}`);
    else if (b.t === 'img') out += `<figure><img src="img/${num}/${b.src}" alt="${b.cap ? esc(strip(b.cap)) : '図'}" loading="lazy" data-zoom>${b.cap ? `<figcaption>${b.cap}</figcaption>` : ''}</figure>`;
    else if (b.t === 'lock') out += SIMG[num + '/' + b.src] ? wsf(SIMG[num + '/' + b.src]) : `<p class="sm">🔒 この部分は合言葉を入れると表示されます。<button data-unlock="1" style="font:inherit;font-size:13px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);min-height:36px;padding:0 10px;cursor:pointer">合言葉を入れる</button></p>`;
    else if (b.t === 'table') out += `<div class="scroll"><table${b.rows.length > 1 && b.rows[0].length <= 3 && b.rows[0].every(x => /^<b>.*<\/b>$/.test(x)) ? ' class="stk"' : ''}>${b.rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;
  }
  return out + (ul ? '</ul>' : '');
}
const wsf = src => `<div class="wsbar"><button data-wsfbig>${ls.get(PFX + 'wsbig') === '1' ? '元の大きさ' : 'もっと大きく'}</button></div><div class="wsw wsf${ls.get(PFX + 'wsbig') === '1' ? ' big' : ''}"><img src="${src}" alt="授業プリント（完成版）"></div>`;
function bindWsf(root) { root.querySelectorAll('[data-wsfbig]').forEach(b => b.onclick = () => { const on = ls.get(PFX + 'wsbig') !== '1'; ls.set(PFX + 'wsbig', on ? '1' : '0'); root.querySelectorAll('.wsf').forEach(w => w.classList.toggle('big', on)); root.querySelectorAll('[data-wsfbig]').forEach(x => x.textContent = on ? '元の大きさ' : 'もっと大きく'); }); }
function renderRead() {
  const secs = nums().flatMap(n => eps[n].sections.filter(s => !/確認問題|センター試験レベル|一問一答|語句記述/.test(s.title)).map(s => ({ ...s, num: n })));
  // 問題の章を除くと ①③⑤ と番号が飛ぶので、見出しの丸数字は出さない
  const name = t => t.replace(/^[①-⑳]\s*/, '');
  $('stage').innerHTML = `<div class="toc">${secs.map((s, i) => `<button data-sec="${i}">${deck === 'all' ? s.num + ' ' : ''}${esc(name(s.title).replace(/（.*$/, '').replace(/^センター試験の/, ''))}</button>`).join('')}</div>
    <div class="read">${secs.map((s, i) => `<h3 id="sec${i}">${deck === 'all' ? s.num + '　' : ''}${esc(name(s.title))}</h3>${blocks(s.num, s.blocks)}`).join('')}</div>`;
  // 見出しが画面の上端（iPhoneでは時計の下のぼやける所）に隠れないよう、少し下に止める
  const sa = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('stage').querySelectorAll('[data-sec]').forEach(b => b.onclick = () => window.scrollTo({ top: Math.max(0, $('sec' + b.dataset.sec).getBoundingClientRect().top + window.scrollY - document.querySelector('.safetop').offsetHeight - (sa ? 56 : 14)) }));
  bindWsf($('stage'));
}

// ===== 合言葉で開く部分（外のサイト版だけ：過去問の全文と授業プリント） =====
let SECRET = null, UNLOCKED = false, SKEY = null; const SIMG = {};
// 過去問の図・原本ページ：外のサイト版では1枚ずつ暗号化してあるので、必要な分だけ読み込んで復号する
async function secUrl(path) {
  if (SIMG[path]) return SIMG[path];
  const r = await fetch('enc/' + path.replace(/\//g, '_') + '.bin'); if (!r.ok) throw new Error('no file');
  const buf = new Uint8Array(await r.arrayBuffer());
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, SKEY, buf.slice(12));
  return SIMG[path] = URL.createObjectURL(new Blob([pt], { type: 'image/png' }));
}
function fillSec(root) { root.querySelectorAll('img[data-sec]').forEach(async im => { try { im.src = await secUrl(im.dataset.sec); } catch (e) { im.alt = '画像を読み込めませんでした。'; } }); }
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const pimg = name => SECRET ? `data-sec="past/${name}" src="${BLANK}"` : `src="img/past/${name}"`;
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function unlock(pass) {
  try {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(SECRET.salt), iterations: SECRET.iter, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(SECRET.iv) }, key, b64(SECRET.ct));
    const d = JSON.parse(new TextDecoder().decode(pt)); SKEY = key;
    for (const [n, qs] of Object.entries(d.q || {})) if (eps[n]) { const have = new Set(eps[n].questions.map(q => q.id)); eps[n].questions.push(...qs.filter(q => !have.has(q.id))); }
    for (const [n, w] of Object.entries(d.ws || {})) if (eps[n]) eps[n].ws = { ...w, src: URL.createObjectURL(new Blob([b64(w.data)], { type: 'image/png' })) };
    for (const [k, v] of Object.entries(d.img || {})) SIMG[k] = URL.createObjectURL(new Blob([b64(v)], { type: 'image/png' }));
    if (d.past) setPast(d.past);
    UNLOCKED = true; ls.set(PFX + 'pass', pass); return true;
  } catch (e) { return false; }
}
function lockForm(msg) {
  $('stage').innerHTML = `<div class="end"><h2>合言葉を入れてください</h2><p>${msg}</p>
    <form id="lf"><input id="lpass" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="合言葉" placeholder="合言葉（カタカナ）" style="font:inherit;font-size:16px;width:100%;padding:12px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);margin-bottom:12px">
    <div class="actions" style="padding-top:0"><button class="btn reveal" type="submit">開く</button></div><p id="lerr" style="color:var(--ng);margin-top:10px"></p></form></div>`;
  $('lf').onsubmit = async ev => { ev.preventDefault(); $('lerr').textContent = '確認しています…';
    const raw = $('lpass').value.normalize('NFKC').trim().replace(/\s+/g, ''), kata = raw.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
    if (await unlock(kata) || (kata !== raw && await unlock(raw))) { render(); } else $('lerr').textContent = '合言葉が違います。'; };
  $('lpass').focus();
}

function renderWs() {
  const list = nums().filter(n => eps[n].ws);
  if (!list.length) { if (SECRET && !UNLOCKED) return lockForm('授業プリントは合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。'); $('stage').innerHTML = '<p class="note">この講の授業プリントはまだありません。</p>'; return; }
  $('stage').innerHTML = `<div class="wsbar"><button id="wsall">全部表示</button><button id="wshide">全部かくす</button><button id="wsbig">${ls.get(PFX + 'wsbig') === '1' ? '元の大きさ' : 'もっと大きく'}</button><span>空欄を押すと答えが出ます。もう一度押すと隠れます。「もっと大きく」では横にずらして読みます。</span></div>` +
    list.map(n => { const w = eps[n].ws, src = w.src || ('img/' + n + '/' + w.img);
      return `${list.length > 1 ? `<p class="sm" style="margin:6px 0">${n} ${esc(eps[n].title)}</p>` : ''}<div class="wsw${ls.get(PFX + 'wsbig') === '1' ? ' big' : ''}"><div class="ws" data-w="${w.w}"><img src="${src}" alt="${n} 授業プリント">${w.boxes.map((b, i) => `<button style="left:${b.x / w.w * 100}%;top:${b.y / w.h * 100}%;width:${b.w / w.w * 100}%;height:${b.h / w.h * 100}%" aria-label="空欄${i + 1}"><span>${esc(b.a)}</span></button>`).join('')}</div></div>`; }).join('');
  const fit = () => document.querySelectorAll('.ws').forEach(el => el.style.setProperty('--wsf', (el.clientWidth / +el.dataset.w * 11.5) + 'px'));
  fit(); new ResizeObserver(fit).observe($('stage'));
  $('stage').querySelectorAll('.ws button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('wsall').onclick = () => $('stage').querySelectorAll('.ws button').forEach(b => b.classList.add('on'));
  $('wsbig').onclick = () => { ls.set(PFX + 'wsbig', ls.get(PFX + 'wsbig') === '1' ? '0' : '1'); renderWs(); };
  $('wshide').onclick = () => $('stage').querySelectorAll('.ws button').forEach(b => b.classList.remove('on'));
}

const pastLocked = () => !PAST.length && !!SECRET && !UNLOCKED;
function render() {
  if (!deck || (deck !== 'all' && !eps[deck])) deck = idx[0].num;
  drawBars();
  if (tab === 'board') renderBoard();
  else if (tab === 'read') renderRead();
  else if (tab === 'ws') renderWs();
  else if (tab === 'past' && pastLocked()) lockForm('過去問は合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。');
  else if (tab === 'past' && !items().length) { $('stage').innerHTML = `<p class="note">${pby === 'year' ? 'この年度の過去問はありません。' : 'この範囲に関係する過去問は、まだ見つかっていません。「年度別」か、ほかの講で探してください。'}</p>`; }
  else openRun();
}

// ===== 操作 =====
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-deck],[data-tab],[data-set],[data-zoom],[data-unlock],[data-pby],[data-pyear]'); if (!t) return;
  if (t.dataset.pby) { saveSess(); pby = t.dataset.pby; ls.set(PFX + 'pby', pby); render(); return; }
  if (t.dataset.pyear) { saveSess(); pyear = t.dataset.pyear; ls.set(PFX + 'pyear', pyear); render(); const b = $('pyrs').querySelector('[aria-pressed="true"]'); if (b) b.scrollIntoView({ inline: 'center', block: 'nearest' }); return; }
  if (t.dataset.unlock) { lockForm('過去問の問題文と解説、授業プリントは合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。'); return; }
  if (t.dataset.deck) { saveSess(); deck = t.dataset.deck; saveView(); hideConfirm(); render(); }
  else if (t.dataset.tab) { saveSess(); tab = t.dataset.tab; saveView(); hideConfirm(); render(); }
  else if (t.dataset.set) { saveSess(); qset = t.dataset.set; saveView(); render(); }
  else if (t.dataset.zoom !== undefined) { $('zimg').src = t.src; $('zimg').alt = t.alt; $('zoom').className = 'zoom on'; $('zbig').textContent = '拡大'; $('zclose').focus(); }
});
$('m3').onclick = () => start('m3'); $('mDue').onclick = () => start('due'); $('mAll').onclick = () => start('all');
const setFmt = f => { fmt = f; ls.set(PFX + 'fmt', f); $('fMc').setAttribute('aria-pressed', f === 'mc'); $('fQa').setAttribute('aria-pressed', f === 'qa'); if (queue.length && tab === 'ichi') renderRun(); };
$('fMc').onclick = () => setFmt('mc'); $('fQa').onclick = () => setFmt('qa');
document.documentElement.style.setProperty('--fs', '17px');   // 文字の大きさは「中」で統一（選ぶ部品はなくした）
const hideConfirm = () => { $('confirm').hidden = true; };
$('reset').onclick = () => { $('cmsg').textContent = `「${$('dTitle').textContent}」の${TABN[tab]}${tab === 'quiz' && qset !== 'all' ? '（' + SETN[qset] + '）' : ''}${tab === 'past' && pby === 'year' ? '（' + pyear + '年）' : ''}の記録を消しますか？`; $('confirm').hidden = false; };
$('cno').onclick = hideConfirm;
$('cyes').onclick = () => { items().forEach(x => delete srs[x.id]); saveSrs(); hideConfirm(); start('m3'); };
$('zclose').onclick = () => { $('zoom').className = 'zoom'; };
$('zbig').onclick = () => { const z = $('zoom'); z.classList.toggle('big'); $('zbig').textContent = z.classList.contains('big') ? '縮小' : '拡大'; };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('zoom').className = 'zoom'; return; }
  if (!isRun() || e.target.closest('input,select,textarea')) return;
  const opt = document.querySelector(`.opt4[data-k="${+e.key - 1}"],.pk[data-k="${+e.key - 1}"]`);
  if (opt && !revealed) { opt.click(); return; }
  if (revealed && (e.key === 'Enter' || e.key === ' ') && $('nx') && document.activeElement !== $('nx')) { e.preventDefault(); $('nx').click(); return; }
  if (tab === 'ichi' && fmt === 'qa') {
    if (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if ((e.key === ' ' || e.key === 'Enter') && !revealed && $('rv')) { e.preventDefault(); reveal(); }
    else if (revealed && (e.key === 'ArrowRight' || e.key === 'k') && $('ok')) mark(true);
    else if (revealed && (e.key === 'ArrowLeft' || e.key === 'j') && $('ng')) mark(false);
  }
});

fetch('data/index.json').then(r => r.json()).then(async d => {
  idx = d;
  await Promise.all(idx.map(async e => { eps[e.num] = await (await fetch('data/' + e.num + '.json')).json(); }));
  try { const r = await fetch('data/past.json'); if (r.ok) setPast(await r.json()); } catch (e) {}
  try { const r = await fetch('secret.json'); if (r.ok) { SECRET = await r.json(); const p = ls.get(PFX + 'pass'); if (p) await unlock(p); } } catch (e) {}
  restoreView(); render();
}).catch(() => { $('stage').innerHTML = '<p>データを読み込めませんでした。ページを開き直してください。</p>'; });
}

// キーボードを出している間は下のタブを隠す（iPhoneで画面の途中に浮くため）
document.addEventListener('focusin', e => { if (e.target.matches('input[type=text],input[type=password],textarea')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => document.body.classList.remove('kb'));
