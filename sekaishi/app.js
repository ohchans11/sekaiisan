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

const DAY = 86400000, INT = [1, 3, 7, 14, 30], SESSION = 10;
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
const MARK = { check: [...'ABCDEFGH'], center: [...'①②③④⑤⑥⑦⑧'], kako: [...'①②③④⑤⑥⑦⑧'] };
const TABN = { board: '目次', read: '要点', ichi: '一問一答', quiz: '問題', ws: 'プリント' };
const isRun = () => tab === 'ichi' || tab === 'quiz';
// ===== 過去問（センター・共通テスト本試験）=====
let PAST = [], PASTMAP = {}, PASTV = {};
let LEADS = {};   // センターのリード文（設問が指す文章）: leadId → {h 見出し, t 本文, n 注}
// x の付いた問い（古い年度の原本ページ）は、要点の「実際の問題」から開くだけ。年度別の一覧や出題には入れない
const setPast = a => { PAST = (a || []).filter(x => !x.x); PASTMAP = {}; PASTV = {}; (a || []).forEach(x => { PASTMAP[x.id] = x; }); PAST.forEach(x => { (x.v || []).forEach(v => (PASTV[v] = PASTV[v] || []).push(x)); }); };
const pastYears = () => [...new Set(PAST.map(x => x.y))].sort((a, b) => a - b);
const shortEx = x => /センター/.test(x.ex_) ? 'センター' : (/探究/.test(x.ex_) ? '共テ 世界史探究' : '共テ 世界史B');

let idx = [], eps = {}, LIST = null;
let deck = ls.get(PFX + 'deck') || null, tab = ls.get(PFX + 'tab') || 'board', fmt = ls.get(PFX + 'fmt') || 'mc';
let mode = 'm3', queue = [], sessOk = 0, sessNg = 0, sessList = [], revealed = false;
// 一問一答のタブは、答え方（4択 mc ／ 選択肢なしの一問一答 qa）ごとに記録と出題の続きを分ける。
// qa の記録は同じ srs の中に 'q:' を付けた名前で持つ（バックアップ・端末間の引き継ぎがそのまま効く。古い版はこの名前を読まないだけ）
const QA = () => tab === 'ichi' && fmt === 'qa';
const rk = (id, q = QA()) => (q ? 'q:' : '') + id;
const rec = (id, q) => srs[rk(id, q)];
const FMTN = { mc: '4択', qa: '一問一答' };
// 一問一答・問題のタブで選んでいる範囲：'' = 枠の一覧 ／ '003' = その講 ／ 'w1' = 第1話の全講 ／ 'y2020' = 年度別の過去問 ／ 'due' = きょうの復習
let sel = '';
const fixTab = t => t === 'past' ? 'quiz' : (TABN[t] ? t : 'board');
const selKey = () => PFX + 'sel-' + tab;
const loadSel = () => { let s = isRun() ? (ls.get(selKey()) || '') : ''; if (!/^(due|isan|\d{3}|w\d+|y\d{4})$/.test(s) || (s[0] === 'y' && tab !== 'quiz') || (s === 'isan' && tab !== 'ichi')) s = ''; sel = s; };
const setSel = s => { sel = s; ls.set(selKey(), s); };
const restoreView = () => { const d = ls.get(PFX + 'deck'); if (d && eps[d]) deck = d; tab = fixTab(ls.get(PFX + 'tab') || tab); fmt = ls.get(PFX + 'fmt') || fmt; };
const nums = () => [deck];
// 200講ぶんの入れ物：作成済みの講は教材の問題、そのほかの講も過去問データ（講との対応は自動判定）から出す
const pid = src => { const m = /(\d{4})年度[^第]*第(\d+)問[\s\u3000]*問(\d+)/.exec(src || ''); return m ? 'P' + m[1] + '-' + m[2] + '-' + m[3] : null; };
// 一問一答は「純粋な世界史の問題」と「世界遺産と関連させた問題」を分ける。講の枠は世界史だけ、世界遺産は専用の枠（sel = 'isan'）
const isWh = c => c.k === '世界遺産';
const cardsOf = n => eps[n] ? eps[n].cards.filter(c => !isWh(c)).map(c => ({ ...c, num: n, kind: 'ichi' })) : [];
const whCards = () => idx.flatMap(e => eps[e.num].cards.filter(isWh).map(c => ({ ...c, num: e.num, kind: 'ichi' })));
const wordQ = n => eps[n] ? eps[n].questions.map(q => ({ ...q, num: n, kind: 'quiz' })) : [];
const quizOf = n => { const w = wordQ(n), dup = new Set(w.map(q => pid(q.src)).filter(Boolean)); return w.concat((PASTV[+n] || []).filter(x => !dup.has(x.id)).map(x => ({ ...x, kind: 'past' }))); };
const ofNum = n => tab === 'ichi' ? cardsOf(n) : quizOf(n);
const uniq = a => { const s = new Set(); return a.filter(x => !s.has(x.id) && s.add(x.id)); };
const ofWa = w => uniq(LIST.filter(x => x.wa === w).flatMap(x => ofNum(x.num)));
const allOf = () => tab === 'ichi' ? idx.flatMap(e => cardsOf(e.num)).concat(whCards()) : idx.flatMap(e => wordQ(e.num)).concat(PAST.map(x => ({ ...x, kind: 'past' })));
const items = () => {
  if (!sel) return [];
  if (sel === 'due') { const t = today(); return allOf().filter(x => rec(x.id) && rec(x.id).d <= t); }
  if (sel === 'isan') return tab === 'ichi' ? whCards() : [];
  if (sel[0] === 'y') return PAST.filter(x => String(x.y) === sel.slice(1)).map(x => ({ ...x, kind: 'past' }));
  if (sel[0] === 'w') return ofWa(+sel.slice(1));
  return ofNum(sel);
};
const selName = () => {
  if (sel === 'due') return 'きょうの復習';
  if (sel === 'isan') return '世界遺産と関連させた問題';
  if (sel[0] === 'y') return sel.slice(1) + '年度　' + (+sel.slice(1) >= 2021 ? '共通テスト' : 'センター試験');
  if (sel[0] === 'w') { const x = (LIST || []).find(l => l.wa === +sel.slice(1)); return '第' + sel.slice(1) + '話　' + ((x && x.chap) || ''); }
  const x = (LIST || []).find(l => l.num === sel); return sel + '　' + (eps[sel] ? eps[sel].title : x ? x.title : '');
};
const scope = () => tab + '|' + sel + (QA() ? '|qa' : '');
const saveSess = () => { if (isRun() && sel) ls.set(PFX + 's2-' + scope(), JSON.stringify({ mode, queue, sessOk, sessNg, sessList })); };
const loadSess = () => { try { return JSON.parse(ls.get(PFX + 's2-' + scope()) || 'null'); } catch (e) { return null; } };
const saveView = () => { ls.set(PFX + 'deck', deck); ls.set(PFX + 'tab', tab); };

// ===== 上の帯 =====
function drawBars() {
  const run = isRun() && !!sel;
  $('footq').hidden = !(isRun() && !sel); $('reset').hidden = !(run && sel !== 'due');
  const e = eps[deck];
  $('deckRow').hidden = !(tab === 'read' || tab === 'ws');
  document.querySelector('.bar').hidden = !run; $('qtop').hidden = !run;
  if (run) $('qname').textContent = selName();
  document.body.classList.toggle('qa', QA());
  if ($('fmt2')) { $('fmt2').hidden = !(run && tab === 'ichi'); document.querySelectorAll('#fmt2 button').forEach(b => b.setAttribute('aria-pressed', b.dataset.fmt === fmt)); }   // 古い index.html が残っている間は部品がない
  if (e.yt) { $('yt').hidden = false; $('yt').href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(e.yt); } else $('yt').hidden = true;
  $('tabws').hidden = false;   // プリントのタブは常に出す（プリントのない講で消えると探すことになるため）
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  $('sub').textContent = '第' + e.wa + '話 ' + e.chap;
  $('dTitle').textContent = e.num + '　' + e.title;
  updateScore();
}
function updateScore() {
  const run = isRun() && !!sel;
  const it = run && sel !== 'due' ? items() : isRun() ? allOf().filter(x => x.kind !== 'past') : [...eps[deck].cards, ...eps[deck].questions];
  $('known').textContent = it.filter(x => rec(x.id) && rec(x.id).b > 0).length; $('total').textContent = it.length;
  if ($('klab')) $('klab').textContent = tab === 'quiz' ? ' 正解' : ' 覚えた';   // 古い index.html が残っている間は部品がない
  if (run) { const done = sessList.length, tot = done + queue.length; $('barfill').style.width = (tot ? done / tot * 100 : 0) + '%'; }
}

// ===== 出題の組み立て（世界遺産アプリと同じ：新しい問題の間に、間違えた問題と復習を混ぜる） =====
function build3(list) {
  const t = today();
  const wrong = list.filter(x => rec(x.id) && rec(x.id).b === 0).sort((a, b) => (b.star || 0) - (a.star || 0) || (rec(a.id).w || 0) - (rec(b.id).w || 0));
  const due = shuffle(list.filter(x => rec(x.id) && rec(x.id).b > 0 && rec(x.id).d <= t));
  const fresh = list.filter(x => !rec(x.id));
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
  else if (m === 'due') queue = shuffle(list.map(x => x.id));
  else queue = list.map(x => x.id);
  sessOk = 0; sessNg = 0; sessList = []; saveSess(); updateScore(); renderRun();
}
const defMode = () => sel === 'due' ? 'due' : sel[0] === 'y' ? 'all' : 'm3';
function openRun() {
  const ss = loadSess(), its = items(), ids = new Set(its.map(x => x.id));
  new Set(its.map(x => x.num)).forEach(n => { if (n && eps[n] && needNote(n)) loadNote(n); });   // 「ノートで見る」用に、出題範囲の講の授業内容を先に読み込んでおく
  if (ss && Array.isArray(ss.queue) && ss.queue.length) {
    mode = ss.mode || defMode(); queue = ss.queue.filter(i => ids.has(i)); sessOk = ss.sessOk || 0; sessNg = ss.sessNg || 0; sessList = ss.sessList || [];
    if (queue.length) { updateScore(); renderRun(); return; }
  }
  start(defMode());
}
// ===== 枠の一覧：200講ぶんの枠を話ごとに並べ、押した講の範囲から出題する =====
function renderPick() {
  const t = today(), ich = tab === 'ichi', cur = deck;
  const all = allOf(), dueN = q => all.filter(x => rec(x.id, q) && rec(x.id, q).d <= t).length;
  const known = (it, q) => it.filter(x => rec(x.id, q) && rec(x.id, q).b > 0).length;
  const left = s => { try { const q = (JSON.parse(ls.get(PFX + 's2-' + tab + '|' + s + (QA() ? '|qa' : '')) || 'null') || {}).queue; return Array.isArray(q) ? q.length : 0; } catch (e) { return 0; } };
  // 一問一答のタブでは、マスを縦に半分に分けて、左に4択、右に一問一答（選択肢なし）の覚えた割合を別の色で積み上げる
  const box = x => { const it = ofNum(x.num), N = it.length, p = q => N ? Math.round(known(it, q) / N * 100) : 0, a = p(false), b = ich ? p(true) : 0;
    return `<button class="pb${ich ? ' two' : ''}${eps[x.num] && !eps[x.num].stub ? ' made' : ''}${x.num === cur ? ' cur' : ''}${a === 100 && (!ich || b === 100) ? ' full' : ''}" data-pick="${x.num}"${N ? '' : ' disabled'} aria-label="${x.num} ${esc(x.title)}（${N ? N + '問' + (ich ? '、4択 ' + a + '%、一問一答 ' + b + '%' : '') : '準備中'}）">` +
      (ich ? `<i class="h1${a === 100 ? ' f' : ''}" style="height:${a}%"></i><i class="h2${b === 100 ? ' f' : ''}" style="height:${b}%"></i>` : `<i style="height:${a}%"></i>`) + `<b>${x.num}</b></button>`; };
  const dueBtn = q => { const n = dueN(q); return n ? `<button class="pdue" data-pick="due"${ich ? ` data-fmt="${q ? 'qa' : 'mc'}"` : ''}><span>きょうの復習${ich ? '（' + FMTN[q ? 'qa' : 'mc'] + '）' : ''}</span><b>${n}問 ▶</b></button>` : ''; };
  const lf = left(cur), locked = !ich && pastLocked(), wh = ich ? whCards() : [];
  const yrs = (nm, f) => { const ys = pastYears().filter(f).reverse(); return ys.length ? `<p class="sm pn">${nm}</p><div class="py">${ys.map(y => { const it = PAST.filter(x => x.y === y); return `<button data-pick="y${y}"><b>${y}</b><small>${known(it)}/${it.length}</small></button>`; }).join('')}</div>` : ''; };
  $('stage').innerHTML = `<div class="pick">` +
    (ofNum(cur).length ? `<button class="btn reveal pgo" data-pick="${cur}"><small>${lf ? 'つづきから（あと' + lf + '問）' : 'いまの講'}${ich ? '・' + FMTN[fmt] : ''}</small><span>▶ ${cur}　${esc(eps[cur].title)}</span></button>` : '') +
    (ich ? dueBtn(false) + dueBtn(true) : dueBtn(false)) +
    (ich && wh.length ? `<button class="pdue pisan" data-pick="isan"><span>世界遺産と関連させた問題</span><b><span class="cm">${known(wh, false)}</span>・<span class="cq">${known(wh, true)}</span>/${wh.length} ▶</b></button>` : '') +
    `<h3 class="ph">講を選ぶ</h3><p class="sm pn">番号を押すと、その講の${ich ? '一問一答（純粋な世界史の問題）' : '問題'}が出ます。${ich ? 'マスの左半分は4択、右半分は一問一答（選択肢なし）で覚えた割合です。' : '緑の部分は覚えた割合です。教材がまだない講は、過去問だけが出ます。'}</p>` +
    (ich ? `<p class="plg"><span class="cm">■</span> 4択　<span class="cq">■</span> 一問一答</p>` : '') +
    [...new Set(LIST.map(x => x.wa))].map(w => { const r = LIST.filter(x => x.wa === w), any = r.some(x => ofNum(x.num).length);
      return `<section class="pw"><h4><span>第${w}話　${esc(r[0].chap || '')}</span>${any ? `<button data-pick="w${w}" aria-label="第${w}話の全講から出す">全講から ▶</button>` : ''}</h4><div class="pg">${r.map(box).join('')}</div></section>`; }).join('') +
    (ich ? ''
      : `<h3 class="ph">過去問を年度別に解く</h3>` + (locked ? `<button class="pdue" data-unlock="1"><span>🔒 過去問は合言葉で開きます</span><b>開く</b></button>` : yrs('共通テスト', y => y >= 2021) + yrs('センター試験', y => y < 2021))) +
    (bkDue() ? `<button class="pbk" data-bk="1">記録のバックアップを${+ls.get(PFX + 'bk') ? '2週間以上' : 'まだ'}していません。ここを押すと保存できます。</button>` : '') +
    `</div>`;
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
function nextInfo() { const t = today(); let tm = 0, wk = 0; (sel === 'due' ? allOf() : items()).forEach(x => { const s = rec(x.id); if (s) { if (s.d <= t + DAY) tm++; if (s.d <= t + 7 * DAY) wk++; } }); return `明日の復習：${tm}問　／　1週間以内：${wk}問`; }
// 動画に出ない内容をふくむ問題の印と、答えのあとの一言
const supBadge = c => c && c.sup ? '<span class="badge supb" title="この講の動画には出てこない内容をふくむ問題">動画外</span>' : '';
const supNote = c => c && c.sup ? '<p class="supn">※ この講の動画には出てこない内容をふくむ問題です。センター試験レベルで知っておきたいこととして、教科書から補っています（要点の「教科書で補っておきたいこと」）。</p>' : '';
function reviewList() {
  if (!sessList.length) return '';
  return `<div class="rev"><h3>今回の${sessList.length}問のふりかえり</h3><ol>${sessList.map(([id, ok]) => { const c = byId(id); if (!c) return '';
    if (c.kind === 'past') return `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${c.y}年 ${shortEx(c)} 第${c.dai}問 問${c.q}　${esc(c.th || '')}</div><div class="ra">${c.uv ? '' : '正解：' + (c.a == null ? '未確認' : c.a + 1) + '　'}${esc(c.tp || '')}</div></li>`;
    return c.kind === 'ichi'
      ? `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${c.f}${supBadge(c)}</div><div class="ra">答え：${esc(c.b)}${c.y ? '（' + esc(c.y) + '）' : ''}</div></li>`
      : c.set === 'kj' ? `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${esc(c.q)}${supBadge(c)}</div><div class="ra">答え：${esc(c.a)}</div><div class="rt">${esc(c.ex)}</div></li>`
      : `<li class="${ok ? 'okk' : 'ngg'}"><div class="rq">${ok ? '○' : '✕'} ${esc(c.q)}${supBadge(c)}</div><div class="ra">答え：${MARK[c.set][c.ans]}　${esc(c.ch[c.ans])}</div><div class="rt">${esc(c.ex)}</div></li>`; }).join('')}</ol></div>`;
}
// 終わりの画面：今回の結果（○と✕）と、この範囲の全体で「何問中何問」覚えたかを分けて出す
const sessLine = () => `<p class="sess">今回の${sessOk + sessNg}問　<b class="o">○ ${sessOk}問</b>　<b class="x">✕ ${sessNg}問</b>${sessNg && mode === 'm3' ? '<small>✕の問題は、次の回にもう一度出ます。</small>' : ''}</p>`;
function totBlock() {
  if (sel === 'due') return '';
  const it = items(), n = it.length; if (!n) return '';
  const k = it.filter(x => rec(x.id) && rec(x.id).b > 0).length, w = it.filter(x => rec(x.id) && rec(x.id).b === 0).length, unit = tab === 'quiz' ? '正解' : '覚えた';
  const pc = x => (x / n * 100).toFixed(1) + '%';
  return `<div class="tot"><div class="totl">${esc(selName())}${tab === 'ichi' ? '（' + FMTN[fmt] + '）' : ''}</div>
    <div class="totn">${n}問中 <b>${k}</b>問 ${unit}</div>
    <div class="totbar" role="img" aria-label="${n}問中${k}問 ${unit}"><i class="k" style="width:${pc(k)}"></i><i class="w" style="width:${pc(w)}"></i></div>
    <div class="totleg"><span><i class="k"></i>${unit} ${k}問</span><span><i class="w"></i>間違えたまま ${w}問</span><span><i class="n"></i>まだ出ていない ${n - k - w}問</span></div></div>`;
}
function renderRun() {
  revealed = false; const st = $('stage');
  if (!queue.length) {
    // 終わったら、次に開いたときは枠の一覧から（この画面のボタンで続きも選べる）
    ls.set(PFX + 's2-' + scope(), 'null'); ls.set(selKey(), '');
    const back = '<button class="btn back2" id="toPick">一覧にもどる</button>', unit = tab === 'quiz' ? '正解' : '覚えた';
    const it = items(), t = today(), fresh = it.filter(x => !rec(x.id)).length, wrong = it.filter(x => rec(x.id) && rec(x.id).b === 0).length, dueN = it.filter(x => rec(x.id) && rec(x.id).b > 0 && rec(x.id).d <= t).length;
    const again = `<button class="btn ng" id="restart">全${it.length}問をはじめから解く</button>`;
    if (mode === 'm3') {
      const more = fresh + wrong + dueN, none = !sessOk && !sessNg;
      st.innerHTML = `<div class="end">${none ? `<h2>ここは全部覚えています</h2><p>次に出てくるのは、忘れかけたころです。</p>${totBlock()}<p class="next">${nextInfo()}</p>` : `<h2>おつかれさまでした</h2>${sessLine()}${totBlock()}`}
        <div class="actions">${more ? `<button class="btn reveal" id="next3">▶ 次の${Math.min(SESSION, more)}問</button>` : again}${back}</div>${reviewList()}</div>`;
    } else {
      const done = mode === 'due' && !sessOk && !sessNg;
      st.innerHTML = `<div class="end">${done ? '<h2>きょうの復習は終わっています</h2><p>次に出てくるのは、忘れかけたころです。</p>' : `<h2>おしまい</h2>${sessLine()}${totBlock()}`}
        <p class="next">${nextInfo()}</p><div class="actions">${mode === 'due' ? '' : again}${back}</div>${reviewList()}</div>`;
    }
    if ($('next3')) $('next3').onclick = () => { setSel(sel); start('m3'); window.scrollTo({ top: 0 }); };
    if ($('restart')) $('restart').onclick = () => { setSel(sel); start('all'); window.scrollTo({ top: 0 }); };
    $('toPick').onclick = toPick; updateScore(); return;
  }
  const c = byId(queue[0]); if (!c) { queue.shift(); return renderRun(); }
  const s = rec(c.id), stage = !s ? 'はじめて' : (s.b > 0 ? '復習' + s.b + '回目' : 'もう一度');
  // 世界遺産と関連させた問題には印を付ける。復習（両方が混ざる）では、純粋な世界史の問題にも印を付けて区別する
  const kindb = c.kind === 'ichi' ? (isWh(c) ? '<span class="badge whb">世界遺産</span>' : sel === 'due' ? '<span class="badge">世界史</span>' : '') : '';
  // 動画に出ない内容（要点の「教科書で補っておきたいこと」）をふくむ問題には印を付ける。データの sup は tools/sup_mark.py が決める
  const where = kindb + supBadge(c) + ((sel === 'due' || sel === 'isan' || sel[0] === 'w') && c.num ? `<span class="badge">${c.num} ${esc(eps[c.num].title)}</span>` : '');
  const cnt = `<span class="count">${stage}　あと ${queue.length} 問</span>`;
  if (c.kind === 'ichi') {
    st.innerHTML = `<div class="meta"><span class="site">問${c.no}</span><span class="star" title="頻出度">${'★'.repeat(c.star)}${'☆'.repeat(5 - c.star)}</span>${where}${cnt}</div>
      <p class="q">${c.f}</p><div class="ans" id="ans"><div class="a">${c.b}</div>${c.y ? `<p class="y">${esc(c.y)}</p>` : ''}${c.x ? `<p class="ex"><b>解説</b>　${c.x}</p>` : ''}${supNote(c)}${c.wh ? whChip(c.wh) : ''}${figHtml(c)}${noteBtn(c)}</div>
      <div class="actions" id="act"><button class="btn reveal" id="rv">答えを見る</button></div>`;
    if (fmt === 'mc') { mc(null, null, c); bindNote(c); return; }
    $('rv').onclick = reveal; bindNote(c); return;
  }
  if (c.kind === 'past') return renderPast(c, cnt);
  if (c.set === 'kj') return renderKj(c, cnt, where);
  const v = mixed(c);
  // 教材の過去問のうち、もとの問題に地図や写真があるものは、過去問データの図（原本）を上に出す
  const pp = c.set === 'kako' ? PASTMAP[pid(c.src)] : null;
  const pf = pp && pp.fig && pp.img ? `<figure class="pfig"><img ${pimg(pp.img)} alt="${esc(c.src)}の図（原本）" data-zoom></figure><p class="sm figno">もとの問題の図です。タップすると大きく表示します。</p>` : '';
  st.innerHTML = `<div class="meta"><span class="site">${SETN[c.set]}</span>${c.src ? `<span class="badge kako">${esc(c.src)}</span>` : ''}${where}${cnt}</div>${pf}
    <p class="q">${esc((pf ? c.q.replace(/(このページのあとの|下の)「過去問の図」/, '上の図') : c.q).replace(/\u3000([a-c])\u3000/g, '\n$1　'))}</p>
    <div class="ans" id="ans"><p class="ex"><b>解説</b>　${esc(v.ex)}</p>${supNote(c)}${figHtml(c)}${noteBtn(c)}</div><div class="actions" id="act"></div>`;
  if (pf) fillSec(st);
  mc(v.ch.map(esc), v.ans, c); bindNote(c);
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
    <div class="ans" id="ans"><div class="a">${esc(c.a)}</div>${c.ex ? `<p class="ex"><b>解説</b>　${esc(c.ex)}</p>` : ''}${supNote(c)}${figHtml(c)}${noteBtn(c)}</div>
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
// センターの設問が指す文章（リード文）：設問の「下線部③」「空欄ア」にあたる所を目立たせ、まずその前後の文だけを出す
function leadHtml(c) {
  const L = c.ld && LEADS[c.ld]; if (!L || !L.t) return '';
  const M = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳', flat = c.t.replace(/\s+/g, '');
  const us = [...flat.matchAll(/下線部([0-9０-９]+|[①-⑳])/g)].map(m => { const x = m[1].normalize('NFKC'); return /^\d+$/.test(x) ? M[+x - 1] : x; });
  const bs = [...flat.matchAll(/空欄([ア-ン])/g)].map(m => m[1]).concat((flat.match(/^問\d+([ア-ン])に入れる/) || []).slice(1));
  const fmt = s => esc(s).replace(/\[u\]([①-⑳]?)([\s\S]*?)\[\/u\]/g, (m, n, body) => `<u${us.includes(n) ? ' class="hit"' : ''}>${n ? `<b>${n}</b>` : ''}${body}</u>`)
    .replace(/［([ア-ン])］/g, (m, k) => `<span class="blk${bs.includes(k) ? ' hit' : ''}">${k}</span>`).replace(/\n/g, '<br>');
  // 目立たせる所を含む文（。から。まで）だけを抜き出す
  const t = L.t, rs = [];
  const add = (i, j) => { let a = Math.max(t.lastIndexOf('。', i - 1), t.lastIndexOf('\n', i - 1)) + 1, b = t.indexOf('。', j); const nl = t.indexOf('\n', j); b = b < 0 ? (nl < 0 ? t.length : nl) : b + 1; rs.push([a, b]); };
  for (const m of t.matchAll(/\[u\]([①-⑳]?)[\s\S]*?\[\/u\]/g)) if (us.includes(m[1])) add(m.index, m.index + m[0].length);
  for (const m of t.matchAll(/［([ア-ン])］/g)) if (bs.includes(m[1])) add(m.index, m.index + m[0].length);
  rs.sort((x, y) => x[0] - y[0]); const mg = []; for (const r of rs) { const l = mg[mg.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else mg.push(r.slice()); }
  const part = mg.map(r => t.slice(r[0], r[1]).trim()).join(' …… ');
  const whole = `<p class="lhd">${esc(L.h)}</p><p>${fmt(t)}</p>${L.n ? `<p class="sm">※${esc(L.n)}</p>` : ''}`;
  const sec = (c.ld.split('-')[2] || '');
  return `<div class="lead" id="lead"><p class="lh">第${c.dai}問${/^[A-Z]$/.test(sec) ? ' ' + sec : ''} の文章${part ? '（設問が指す部分）' : ''}</p>` +
    (part ? `<div id="leadPart"><p>${fmt(part)}</p><button class="lmore" id="leadAll">文章を全部見る</button></div><div id="leadFull" hidden>${whole}</div>` : `<div>${whole}</div>`) + `</div>`;
}
function bindLead() { const b = $('leadAll'); if (b) b.onclick = () => { $('leadPart').hidden = true; $('leadFull').hidden = false; }; }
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
  st.innerHTML = meta + leadHtml(c) + (im ? `<figure class="pfig"><img ${pimg(im)} alt="${c.y}年 第${c.dai}問 問${c.q}の問題（原本）" data-zoom></figure><p class="sm figno">図をタップすると大きく表示します。</p>${/-[A-Z]\.png$/.test(c.img) ? `<p class="q pre">${esc(sp.stem)}</p>` : ''}` : `<p class="q pre">${esc(sp.stem)}</p>${c.fig ? '<p class="sm figno">※この問題には地図・図・資料があります（アプリでは省略）。文章だけで解ける選択肢もあります。</p>' : ''}`) + `
    <div class="ans" id="ans"><p class="ex pre"><b>解説</b>\n${esc(c.e || '解説はまだありません。')}</p></div><div class="actions" id="act"></div>`;
  fillSec(st); bindLead();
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
    <div class="wsbar ppbar"><button id="ppbig">${big ? '元の大きさ' : 'もっと大きく'}</button><span>原本のページ（${c.pgs.length}枚）です。iPhoneを横向きにすると大きく読めます。${c.pgs.length > 1 ? '資料から問' + c.q + 'まで順に並んでいます。' : ''}${c.qy != null ? '赤い点線が問' + c.q + 'の始まりです。' : ''}</span></div>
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
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - document.querySelector('.safetop').offsetHeight - (navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 38 : 70)) }); }, 80);
}
// 教材の確認問題・センターレベル問題は、選択肢を毎回並べかえて出す（正解がいつも同じ番号にならないように）。
// 過去問は本番どおりの順。「a―正 b―誤」のような組合せの選択肢と、解説がA〜Dの記号で選択肢を指している問いも元の順のまま。
// 解説の中の①〜④は、並べかえたあとの番号に合わせて書きかえる。
function mixed(c) {
  const n = c.ch.length, M = '①②③④⑤⑥⑦⑧', ex = c.ex || '';
  if ((c.set !== 'check' && c.set !== 'center') || n < 3 || c.ch.every(x => /[―－—]/.test(x)) || /[A-H][は．、がを]/.test(ex) || c.ch.some(x => /^(上の|以上の|すべて|いずれも|どれも)/.test(x))) return { ch: c.ch, ans: c.ans, ex };
  const p = shuffle(c.ch.map((_, i) => i));   // p[表示の位置] = 元の位置
  return { ch: p.map(i => c.ch[i]), ans: p.indexOf(c.ans), ex: ex.replace(/[①②③④⑤⑥⑦⑧]/g, m => { const o = M.indexOf(m); return o < n ? M[p.indexOf(o)] : m; }) };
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
  act.innerHTML = '<button class="btn ng" id="ng">✕ 言えなかった</button><button class="btn ok" id="ok">○ 言えた</button>';
  $('ng').onclick = () => mark(false); $('ok').onclick = () => mark(true);
}
function mark(ok) {
  const id = queue.shift(), t = today(), k = rk(id);
  sessList.push([id, ok ? 1 : 0]);
  const u = Math.floor(Date.now() / 6e4);   // 答えた時刻（分）。端末どうしで記録を合わせるとき、あとで答えた方を残すため
  if (ok) { const b = Math.min(((srs[k] && srs[k].b) || 0) + 1, INT.length); srs[k] = { b, d: t + INT[b - 1] * DAY, u }; sessOk++; }
  else { sessNg++; if (mode === 'm3') srs[k] = { b: 0, d: t, w: Date.now(), u }; else { srs[k] = { b: 0, d: t + DAY, w: Date.now(), u }; if (sel[0] !== 'y') queue.splice(Math.min(3, queue.length), 0, id); } }   // 年度別は本番と同じく1問1回（間違いは翌日の復習へ）
  saveSrs(); saveSess(); updateScore(); renderRun(); window.scrollTo({ top: 0 });
}


// ===== 問題 → ノート（要点のその部分と板書）=====
const unesc = s => { const t = document.createElement('textarea'); t.innerHTML = strip(String(s).replace(/<rt>.*?<\/rt>/g, '')); return t.value; };
function chunks(num) {
  const ss = (eps[num].sections || []).filter(s => s.blocks.length), sec = ss.find(s => /授業内容/.test(s.title)) || ss.find(s => /要点整理/.test(s.title)); if (!sec) return [];
  const out = []; let cur = null;
  for (const b of sec.blocks) { if (b.t === 'h2' || !cur) { cur = { title: b.t === 'h2' ? strip(b.h) : sec.title, bs: [] }; out.push(cur); } cur.bs.push(b); }
  out.forEach(ch => ch.sec = sec.title);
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
// ===== 世界遺産アプリ（世界遺産検定）との連携 =====
// data/wh.json: 講に出てくる遺産のうち、世界遺産アプリにもあるもの（名前は世界遺産アプリの表記）
let WH = {};
const WH_URL = /github\.io$/.test(location.hostname) ? '../' : 'https://ohchans11.github.io/sekaiisan/';
const whChip = n => WH[n] ? `<button class="whc" data-whn="${esc(n)}">世界遺産検定 ▸</button>` : '';
const whMark = t => esc(t).replace(/【(.+?)】/g, '<b>$1</b>');
function openWh(name) {
  const w = WH[name]; if (!w) return;
  const sh = $('sheet'), y = window.scrollY;
  const close = () => { sh.classList.remove('on'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; window.scrollTo({ top: y }); };
  const meta = [w.c, w.t, w.y ? w.y + '登録' : '', w.cr ? '登録基準 ' + w.cr : ''].filter(Boolean).join('｜');
  $('sheetIn').innerHTML = `<p class="sm" style="margin:4px 0 2px">世界遺産検定（世界遺産アプリ）での名前</p>
    <h3 style="margin:0 0 6px;line-height:1.45">${esc(name)}</h3>
    <p class="sm" style="margin:0 0 4px">${esc(meta)}</p>
    ${w.imp ? `<p class="sm" style="margin:0 0 10px">検定での重要度　<span style="color:var(--gold);letter-spacing:2px">${'★'.repeat(4 - w.imp)}</span><span style="color:var(--line);letter-spacing:2px">${'★'.repeat(w.imp - 1)}</span></p>` : ''}
    ${w.cl && w.cl.length ? `<div class="read" style="margin-top:4px"><h4 style="margin-top:6px">検定で問われる3つの説明</h4><ul>${w.cl.map(t => `<li>${whMark(t)}</li>`).join('')}</ul></div>` : ''}
    <div class="read"><h4>世界史でこの遺産が出てくる講</h4></div>
    ${w.v.filter(n => eps[n]).map(n => `<button class="btn back2" style="width:100%;margin:0 0 8px;text-align:left;padding:10px 14px" data-whgo="${n}">▶ ${n}　${esc(eps[n].title)}</button>`).join('')}
    <p style="margin:14px 0 0;text-align:center"><a href="${WH_URL}#s=${encodeURIComponent(name)}" target="_blank" rel="noopener" style="color:var(--ai);font-weight:700">世界遺産アプリを開く</a></p>`;
  $('sheetIn').querySelectorAll('[data-whgo]').forEach(b => b.onclick = () => { close(); goWh(b.dataset.whgo); });
  $('sheetBack').textContent = '▶ もどる'; sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden'; $('sheetBack').onclick = close;
}
// その講の要点の「世界遺産」のところを開く
function goWh(n) {
  if (!eps[n]) return;
  goDeck(n, 'read');
  requestAnimationFrame(() => { const b = $('stage').querySelector('[data-wh]'); if (b) b.click(); else window.scrollTo({ top: 0 }); });
}
// ほかのアプリからの入口: #005（その講の要点） #005-wh（その講の世界遺産） #wh=遺産名（その遺産が出てくる最初の講の世界遺産）
function fromHash() {
  let h = ''; try { h = decodeURIComponent((location.hash || '').slice(1)); } catch (e) { return false; }
  if (!h) return false;
  let m = /^(\d{3})(-wh)?$/.exec(h), n = m && m[1], wh = m && m[2];
  if (!m && /^wh=/.test(h)) { const w = WH[h.slice(3)]; n = w && w.v.find(x => eps[x]); wh = true; }
  if (!n || !eps[n]) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  if (wh) goWh(n); else { goDeck(n, 'read'); window.scrollTo({ top: 0 }); }
  return true;
}
// ===== 要点の「過去問から覚える正しい文」の各行から、実際の問題を開く =====
// 行と問いの対応は、作成のとき tools/pq_match.py が付ける（li の pq＝問いの id の並び）
const pqChip = ids => `<button class="pqb" data-pq="${esc(ids.join(','))}">実際の問題 ›</button>`;
function pqItem(id) {
  if (id[0] !== 'P') {   // 教材の過去問（その講のWordにある問い）
    const num = id.slice(0, 3), q = eps[num] && eps[num].questions.find(x => x.id === id); if (!q) return null;
    const pp = PASTMAP[pid(q.src)], fig = pp && pp.fig && pp.img ? pp.img : '';
    return { head: q.src, fig, figNote: 'もとの問題の図です。タップすると大きく表示します。', stem: (fig ? q.q.replace(/(このページのあとの|下の)「過去問の図」/, '上の図') : q.q).replace(/\u3000([a-c])\u3000/g, '\n$1　'), ch: q.ch, a: q.ans, ex: q.ex };
  }
  const p = PASTMAP[id]; if (!p) return null;
  const head = `${p.y}年度 ${p.ex_} 第${p.dai}問 問${p.q}`;
  if (p.pgs && p.a != null) return { head, th: p.th, p, pgs: p.pgs, ch: Array.from({ length: p.n }, () => ''), a: p.a, alt: p.alt, tp: p.tp, an: p.an };   // 共通テスト：原本のページ
  if (!p.full) return { head, th: p.th, none: true, tp: p.tp, a: p.a, uv: p.uv, ch: [], ex: p.e };
  const sp = splitPast(p), whole = p.img && !/-[A-Z]\.png$/.test(p.img);
  return { head, th: p.th, lead: leadHtml(p).replace(' id="lead"', '').replace(/id="lead(Part|All|Full)"/g, 'data-ld="$1"'), fig: p.img || '', figNote: '図をタップすると大きく表示します。',
    stem: whole ? '' : sp.stem, ch: p.a == null ? [] : sp.ch, a: p.a, alt: p.alt, uv: p.uv, ex: p.e, an: p.an, omit: p.fig && !p.img };
}
function openPq(ids, li) {
  const sh = $('qsheet'), its = ids.map(pqItem).filter(Boolean), M = MARK.kako, y = window.scrollY, under = $('sheet').classList.contains('on');
  let src = ''; if (li) { const x = li.cloneNode(true); x.querySelectorAll('button').forEach(b => b.remove()); src = x.innerHTML; }
  const card = (c, i) => `<div class="card pqc" data-i="${i}"><div class="meta"><span class="badge kako">${esc(c.head)}</span></div>${c.th ? `<p class="pth">${esc(c.th)}</p>` : ''}` +
    (c.none ? `<p class="sm">この年度は、公式サイトでの公開が終わっていて問題文がありません。出題された内容の要点だけ確認できます。</p><p class="q">${esc(c.tp || '')}</p>`
      : (c.lead || '') +
        (c.pgs ? `<p class="sm figno">原本のページ（${c.pgs.length}枚）です。${c.p.qy != null ? '赤い点線が問' + c.p.q + 'の始まりです。' : ''}タップすると大きく表示します。</p><div class="pqpg">${c.pgs.map((g, k) => `<div class="ppg"><img ${pimg(g[0])} width="${g[1]}" height="${g[2]}" alt="${esc(c.head)} 原本 ${k + 1}枚目" data-zoom>${k === (c.p.qi == null ? c.pgs.length - 1 : c.p.qi) && c.p.qy != null ? `<i class="ppm" style="top:${(c.p.qy * 100).toFixed(2)}%"></i>` : ''}</div>`).join('')}</div>` : '') +
        (c.fig ? `<figure class="pfig"><img ${pimg(c.fig)} alt="${esc(c.head)}の図（原本）" data-zoom></figure><p class="sm figno">${c.figNote}</p>` : '') +
        (c.stem ? `<p class="q pre">${esc(c.stem)}</p>` : '') + (c.omit ? '<p class="sm figno">※この問題には地図・図・資料があります（アプリでは省略）。</p>' : '') +
        (c.ch.length ? `<div class="${c.pgs ? 'pqn' : 'opts4'}">${c.ch.map((x, k) => c.pgs ? `<button class="pk" data-k="${k}">${M[k]}</button>` : `<button class="opt4" data-k="${k}"><span class="no">${M[k]}</span><span>${esc(x) || '　'}</span></button>`).join('')}</div>` : '')) +
    `<div class="verdict"></div><div class="pqa" hidden>${c.a != null && !c.uv ? `<p class="pqr">正解 ${M[c.a]}${c.alt != null ? ' または ' + M[c.alt] : ''}${c.ch[c.a] ? '　' + esc(c.ch[c.a]) : ''}</p>` : '<p class="sm">正解のデータが確認できていない問題です。</p>'}${c.an ? `<p class="sm">※${esc(c.an)}</p>` : ''}${c.pgs && c.tp ? `<p class="sm">内容：${esc(c.tp)}</p>` : ''}${c.ex ? `<p class="ex pre"><b>解説</b>\n${esc(c.ex)}</p>` : ''}</div>
    <button class="btn reveal pqrv">答えを見る</button></div>`;
  $('qsheetIn').innerHTML = (src ? `<div class="pqsrc"><span>要点の文</span><p>${src}</p></div>` : '') +
    (its.length ? `<p class="pqt">この文のもとになった、実際の問題${its.length > 1 ? `（${its.length}問）` : ''}</p>` + its.map(card).join('') + '<p class="sm pqf">ここで答えても、学習の記録には入りません。</p>'
      : SECRET && !UNLOCKED ? '<div class="card"><p>🔒 過去問は合言葉で守っています。合言葉を入れると、ここに実際の問題が出ます。</p><div class="actions"><button class="btn reveal" data-unlock="1">合言葉を入れる</button></div></div>'
        : '<div class="card"><p>この問題のデータを読み込めませんでした。</p></div>');
  $('qsheetIn').querySelectorAll('.pqc').forEach(el => {
    const c = its[+el.dataset.i];
    const show = k => {
      if (el.dataset.done) return; el.dataset.done = '1';
      el.querySelectorAll('[data-k]').forEach((x, m) => { x.disabled = true; if (m === c.a || (c.alt != null && m === c.alt)) x.classList.add('right'); else if (m === k) x.classList.add('wrong'); });
      if (k >= 0) { const ok = k === c.a || (c.alt != null && k === c.alt), v = el.querySelector('.verdict'); v.textContent = ok ? '○ 正解' : '✕ ざんねん'; v.className = 'verdict ' + (ok ? 'ok' : 'ng'); }
      el.querySelector('.pqa').hidden = false; el.querySelector('.pqrv').hidden = true;
    };
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => show(+b.dataset.k));
    el.querySelector('.pqrv').onclick = () => show(-1);
    const la = el.querySelector('[data-ld="All"]'); if (la) la.onclick = () => { el.querySelector('[data-ld="Part"]').hidden = true; el.querySelector('[data-ld="Full"]').hidden = false; };
  });
  fillSec($('qsheetIn'));
  sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('qsheetBack').onclick = () => { sh.classList.remove('on'); if (!under) { document.body.style.overflow = ''; window.scrollTo({ top: y }); } };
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
      (v === 'yo' ? `<div class="card read"><p class="sm" style="margin:0 0 4px">${n.num} ${esc(eps[n.num].title)}　${esc(ch.sec.replace(/^[①-⑳]\s*/, ''))}</p>${hl(blocks(n.num, ch.bs.map(b => b.t === 'h2' ? { ...b, t: 'h3' } : b), true), n.keys)}</div>`
        : `<div class="card read">${eps[n.num].boards.map((b, i) => `<figure><img ${isrc(n.num + '/' + b)} alt="${n.num} 板書${i + 1}" data-zoom></figure>`).join('')}<p class="note">板書をタップすると大きく表示します。</p></div>`);
    $('sheetIn').querySelectorAll('[data-v]').forEach(b => b.onclick = () => { show(b.dataset.v); sh.scrollTop = 0; });
    fillSec($('sheetIn'));
  };
  show('yo'); sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('sheetBack').onclick = () => { sh.classList.remove('on'); document.body.style.overflow = ''; window.scrollTo({ top: y }); };
}


// ===== 目次（全200講。教材がまだない講も YouTube へ）=====
const ytb = x => x.yt ? `<a class="ytb" href="https://www.youtube.com/watch?v=${encodeURIComponent(x.yt)}" target="_blank" rel="noopener" aria-label="${x.num} の動画をYouTubeで開く"><svg viewBox="0 0 28 20"><rect width="28" height="20" rx="5"/><path d="M11 5.5v9l8-4.5z"/></svg></a>` : '';
// 話の見出し（押すと中の講が出る）と、その中の講の行。題名を押すとその講に切り替わり、「要点」を押すと要点が開く
const waHtml = (open, cur) => [...new Set(LIST.map(x => x.wa))].map(w => { const r = LIST.filter(x => x.wa === w), c = r[0].chap || '', on = open.includes(w);
  return `<section class="wsec"><div class="wahw"><button class="wah wtog" data-wa="${w}" aria-expanded="${on}"><span><svg class="tri" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>第${w}話${c ? '　' + esc(c) : ''}</span><small>${r[0].num}〜${r[r.length - 1].num}</small></button></div>` +
    (on ? r.map(x => `<div class="row${x.num === cur ? ' cur' : ''}${x.has || x.note ? ' has' : ''}"><button class="t"${eps[x.num] ? ` data-open="${x.num}"` : ' disabled'}><b>${x.num}</b><span>${esc(eps[x.num] ? eps[x.num].title : x.title)}</span></button>${x.has || x.note ? `<button class="yb" data-read="${x.num}" aria-label="${x.num} の要点を開く">要点</button>` : ''}${ytb(x)}</div>`).join('') : '') + '</section>'; }).join('');
function goDeck(n, t) { if (!eps[n]) return; saveSess(); deck = n; if (t) tab = t; else if (isRun()) setSel(n); saveView(); hideConfirm(); render(); }
function openList() {
  const sh = $('sheet'), y = window.scrollY; let open = [];
  const close = () => { sh.classList.remove('on', 'tocsh'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; };
  const draw = () => {
    $('sheetIn').innerHTML = `<div class="lsthead"><h3>目次</h3><button class="lx" id="lstx" aria-label="目次を閉じる">✕</button></div><div class="lst tocl">${waHtml(open, deck)}</div>`;
    $('sheetIn').style.setProperty('--lsth', $('sheetIn').querySelector('.lsthead').offsetHeight + 'px');
    $('lstx').onclick = () => { close(); window.scrollTo({ top: y }); };
    $('sheetIn').querySelectorAll('[data-wa]').forEach(b => b.onclick = () => { const w = +b.dataset.wa, st = sh.scrollTop; open = open.includes(w) ? open.filter(x => x !== w) : open.concat(w); draw(); sh.scrollTop = st; });
    $('sheetIn').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { close(); goDeck(b.dataset.open); window.scrollTo({ top: 0 }); });
    $('sheetIn').querySelectorAll('[data-read]').forEach(b => b.onclick = () => { close(); goDeck(b.dataset.read, 'read'); window.scrollTo({ top: 0 }); });
  };
  draw(); sh.classList.add('on', 'tocsh'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
}
$('listBtn').onclick = openList; $('deckBtn').onclick = openList;


// ===== 記録のバックアップ（ファイルに保存・ファイルから読み込み）。外のサイト版は記録が端末の中だけなので必要 =====
const bkDue = () => !CLOUD && Object.values(srs).filter(r => r && r.b > 0).length >= 30 && Date.now() - (+ls.get(PFX + 'bk') || 0) > 14 * DAY;
function mergeSrs(inc) {   // いまの記録と比べて、あとで答えた方を残す（答えた時刻のない古い記録どうしは、進んでいる方）
  let add = 0, up = 0;
  for (const [id, r] of Object.entries(inc || {})) {
    if (!r || typeof r.b !== 'number' || typeof r.d !== 'number') continue;
    const cur = srs[id], rec = { b: Math.max(0, Math.min(INT.length, Math.round(r.b))), d: r.d, ...(typeof r.w === 'number' ? { w: r.w } : {}), ...(typeof r.u === 'number' ? { u: r.u } : {}) };
    if (!cur) { srs[id] = rec; add++; }
    else if (rec.u && cur.u ? rec.u > cur.u : (rec.b > cur.b || (rec.b === cur.b && rec.d > cur.d))) { srs[id] = rec; up++; }
  }
  saveSrs(); return [add, up];
}
function openBackup() {
  const sh = $('sheet'), y = window.scrollY, last = +ls.get(PFX + 'bk') || 0;
  const day = t => { const x = new Date(t); return x.getFullYear() + '年' + (x.getMonth() + 1) + '月' + x.getDate() + '日'; };
  $('sheetIn').innerHTML = `<h3 style="margin:4px 0 6px">記録のバックアップ</h3>
    <p class="sm" style="margin:0 0 8px">覚えた問題と復習の予定（いま${Object.keys(srs).length}問ぶん）を、1つのファイルにして保存します。機種変更のときや、ホーム画面のアイコンを消してしまったときに、そのファイルを読み込めば元に戻せます。</p>
    ${CLOUD ? '<p class="sm" style="margin:0 0 8px">いま開いているClaudeの中の版は、記録がアカウントに自動で保存されるので、バックアップは必要ありません。ホーム画面の版から記録を移したいときに「読み込む」を使えます。</p>' : ''}
    <p class="sm" id="bkLast" style="margin:0 0 4px">${last ? '最後に保存した日：' + day(last) : 'まだ一度も保存していません。'}</p>
    <div class="actions" style="padding-top:8px"><button class="btn reveal" id="bkSave">記録をファイルに保存する</button>
      <label class="btn back2" style="display:flex;align-items:center;justify-content:center;cursor:pointer">保存したファイルから読み込む<input type="file" id="bkFile" accept=".txt,.json,text/plain,application/json" hidden></label></div>
    <p id="bkMsg" style="margin:12px 0 0;font-size:14px;line-height:1.7"></p>
    <p class="sm" style="margin:12px 0 0">保存を押すと共有の画面が出ます。「"ファイル"に保存」を選ぶと、iPhoneの「ファイル」アプリ（iCloud Drive）に入ります。読み込むときは、同じ場所からそのファイルを選びます。</p>`;
  const msg = t => { $('bkMsg').textContent = t; };
  $('bkSave').onclick = async () => {
    const x = new Date(), name = `世界史学習ノート_記録_${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}.txt`;
    const kv = {}; ['srs', 'fmt', 'deck'].forEach(k => { const v = ls.get(PFX + k); if (v != null) kv[k] = v; });
    const text = JSON.stringify({ app: 'sekaishi', v: 1, t: Date.now(), kv });
    const done = () => { ls.set(PFX + 'bk', String(Date.now())); $('bkLast').textContent = '最後に保存した日：' + day(Date.now()); msg('ファイルを作りました。保存先を選んだ場合は、そこに入っています。'); };
    try { const f = new File([text], name, { type: 'text/plain' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); done(); return; } }
    catch (e) { if (e && e.name === 'AbortError') { msg('保存をやめました。'); return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); done();
  };
  $('bkFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const o = JSON.parse(await f.text()); if (!o || o.app !== 'sekaishi' || !o.kv || !o.kv.srs) throw new Error('x');
      const [add, up] = mergeSrs(JSON.parse(o.kv.srs)); updateScore();
      msg(`読み込みました。新しく入った記録が${add}問、ファイルの方が新しかった記録が${up}問です。同じ問題は、あとで答えた方を残しています。`); }
    catch (err) { msg('このファイルは読み込めませんでした。「記録をファイルに保存する」で作ったファイルを選んでください。'); }
    e.target.value = '';
  };
  $('sheetBack').textContent = '▶ もどる'; sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('sheetBack').onclick = () => { sh.classList.remove('on'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; render(); window.scrollTo({ top: y }); };
}
$('bkBtn').onclick = openBackup;

// ===== 記録の更新：iPhoneとパソコンで同じ「記録ファイル」を読み書きして、達成度をそろえる =====
const SYNCNAME = '世界史学習ノート_記録.txt';
const syncText = () => JSON.stringify({ app: 'sekaishi', v: 1, t: Date.now(), kv: { srs: ls.get(PFX + 'srs') || '{}' } });
const syncMerge = text => {   // ファイルの中身を、いまの記録に合わせる。[新しく入った数, ファイルの方が新しかった数]
  if (!String(text).trim()) return [0, 0];
  const o = JSON.parse(text); if (!o || o.app !== 'sekaishi' || !o.kv || !o.kv.srs) throw new Error('bad');
  const r = mergeSrs(JSON.parse(o.kv.srs)); updateScore(); return r;
};
const idbH = (mode, fn) => new Promise((res, rej) => { try { const o = indexedDB.open('sekaishi-fs', 1); o.onupgradeneeded = () => o.result.createObjectStore('h'); o.onerror = () => rej(o.error);
  o.onsuccess = () => { try { const tx = o.result.transaction('h', mode), rq = fn(tx.objectStore('h')); tx.oncomplete = () => res(rq.result); tx.onerror = () => rej(tx.error); } catch (e) { rej(e); } }; } catch (e) { rej(e); } });
let SYNCH = null;   // パソコン（Chrome・Edge）で選んだ記録ファイル。次からは「更新する」の1回で読み書きできる
function openSync() {
  const sh = $('sheet'), y = window.scrollY, FS = !!(window.showOpenFilePicker && window.showSaveFilePicker);
  const when = t => { const x = new Date(t); return (x.getMonth() + 1) + '月' + x.getDate() + '日 ' + x.getHours() + '時' + String(x.getMinutes()).padStart(2, '0') + '分'; };
  const n = () => Object.keys(srs).length, opt = { types: [{ description: '記録ファイル', accept: { 'text/plain': ['.txt'] } }] };
  const draw = () => {
    const last = +ls.get(PFX + 'sync') || 0;
    $('sheetIn').innerHTML = `<h3 style="margin:4px 0 6px">記録の更新</h3>
      <p class="sm" style="margin:0 0 8px">iPhoneとパソコンで同じ「記録ファイル」を読み書きして、達成度をそろえます。同じ問題は、あとで答えた方の記録が残ります。記録ファイルは、両方から見える場所（iCloud Drive、OneDrive、Googleドライブなど）に置いてください。</p>
      ${CLOUD ? '<p class="sm" style="margin:0 0 8px">いま開いているClaudeの中の版は、記録がアカウントに自動で保存されます。外のサイトの版（ホーム画面のアイコン）と合わせたいときに使ってください。</p>' : ''}
      <p class="sm" id="syLast" style="margin:0 0 4px">${last ? 'この端末で最後に更新した日時：' + when(last) : 'この端末では、まだ更新していません。'}</p>
      ${FS ? `<div class="actions" style="padding-top:8px">${SYNCH ? `<button class="btn reveal" id="syGo">更新する（${esc(SYNCH.name || '記録ファイル')}）</button>` : ''}
          <button class="btn ${SYNCH ? 'back2' : 'reveal'}" id="syOpen">${SYNCH ? '別の記録ファイルを選ぶ' : '記録ファイルを選んで更新する'}</button>
          <button class="btn back2" id="syNew">はじめて使う（記録ファイルを新しく作る）</button></div>
        <p class="sm" style="margin:12px 0 0">一度選ぶと、次からは「更新する」を押すだけで、ファイルの記録を読み込み、合わせた記録をファイルに書き戻します。うまくいかないときは、下の手順でもできます。</p>
        <details style="margin-top:8px"><summary class="sm" style="cursor:pointer">手で読み込む・保存する</summary>` : ''}
      <div class="actions" style="padding-top:8px">
        <label class="btn reveal" id="syInL" style="display:flex;align-items:center;justify-content:center;cursor:pointer">① 記録ファイルを読み込む<input type="file" id="syIn" accept=".txt,.json,text/plain,application/json" hidden></label>
        <button class="btn back2" id="syOut">② この端末の記録をファイルに保存する</button></div>
      <p class="sm" style="margin:12px 0 0">①でもう一方の端末の記録を読み込み、②で合わせた記録を保存します。②では「"ファイル"に保存」を選び、①と同じ場所に同じ名前で保存して「置き換える」を選んでください。はじめてのときは、②だけ行います。</p>
      ${FS ? '</details>' : ''}
      <p id="syMsg" style="margin:12px 0 0;font-size:14px;line-height:1.7"></p>`;
    const msg = t => { $('syMsg').textContent = t; };
    const stamp = () => { ls.set(PFX + 'sync', String(Date.now())); $('syLast').textContent = 'この端末で最後に更新した日時：' + when(Date.now()); };
    // ファイルを読み、いまの記録と合わせて、同じファイルに書き戻す
    const run = async (h, fresh) => {
      try {
        if (h.requestPermission && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') { msg('ファイルを使う許可が出ませんでした。もう一度押して「許可」を選んでください。'); return; }
        let add = 0, up = 0;
        if (!fresh) { try { [add, up] = syncMerge(await (await h.getFile()).text()); } catch (e) { msg('このファイルは記録ファイルではないようです。書きかえずにやめました。「記録の更新」で作ったファイルを選んでください。'); return; } }
        const w = await h.createWritable(); await w.write(syncText()); await w.close();
        SYNCH = h; idbH('readwrite', s => s.put(h, 'sync')).catch(() => {}); stamp();
        const text = fresh ? `記録ファイルを作り、この端末の記録（${n()}問ぶん）を書きました。もう一方の端末で、このファイルを選んで更新してください。` : `更新しました。ファイルから入った記録は、新しく${add}問、ファイルの方が新しかったものが${up}問です。合わせた記録（${n()}問ぶん）をファイルに書き戻しました。`;
        draw(); $('syMsg').textContent = text;
      } catch (e) { if (e && e.name === 'AbortError') msg('やめました。'); else msg('ファイルを読み書きできませんでした。下の「手で読み込む・保存する」を使ってください。'); }
    };
    if ($('syGo')) $('syGo').onclick = () => run(SYNCH, false);
    if ($('syOpen')) $('syOpen').onclick = async () => { try { const [h] = await window.showOpenFilePicker(opt); await run(h, false); } catch (e) { if (!e || e.name !== 'AbortError') msg('ファイルを選べませんでした。下の「手で読み込む・保存する」を使ってください。'); } };
    if ($('syNew')) $('syNew').onclick = async () => { try { const h = await window.showSaveFilePicker({ suggestedName: SYNCNAME, ...opt }); await run(h, true); } catch (e) { if (!e || e.name !== 'AbortError') msg('ファイルを作れませんでした。下の「手で読み込む・保存する」を使ってください。'); } };
    $('syIn').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const [add, up] = syncMerge(await f.text()); msg(`① 読み込みました。新しく入った記録が${add}問、ファイルの方が新しかった記録が${up}問です。続けて②を押して、合わせた記録（${n()}問ぶん）を保存してください。`); $('syOut').className = 'btn reveal'; $('syInL').className = 'btn back2'; }
      catch (err) { msg('このファイルは読み込めませんでした。「記録の更新」か「記録のバックアップ」で作ったファイルを選んでください。'); }
      e.target.value = '';
    };
    $('syOut').onclick = async () => {
      const text = syncText(), done = () => { stamp(); msg('② ファイルを作りました。保存先を選んだ場合は、そこに入っています。もう一方の端末では、このファイルを①で読み込んでください。'); };
      try { const f = new File([text], SYNCNAME, { type: 'text/plain' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); done(); return; } }
      catch (e) { if (e && e.name === 'AbortError') { msg('保存をやめました。'); return; } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = SYNCNAME; document.body.appendChild(a); a.click(); a.remove(); done();
    };
  };
  draw();
  if (FS && !SYNCH) idbH('readonly', s => s.get('sync')).then(h => { if (h && !SYNCH && sh.classList.contains('on') && $('syOpen')) { SYNCH = h; draw(); } }).catch(() => {});
  $('sheetBack').textContent = '▶ もどる'; sh.classList.add('on'); sh.scrollTop = 0; document.body.style.overflow = 'hidden';
  $('sheetBack').onclick = () => { sh.classList.remove('on'); document.body.style.overflow = ''; $('sheetBack').textContent = '▶ 問題にもどる'; render(); window.scrollTo({ top: y }); };
}
if ($('syncBtn')) $('syncBtn').onclick = openSync;   // 古い index.html が残っている間は部品がない
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}   // 端末が勝手に記録を消しにくくする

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
  // 上：今の講のバーと黒板（画面の上に固定）　下：話ごとの目次（▷で開く・閉じる。ここだけスクロール）
  const cur = deck;
  let open; try { open = JSON.parse(ls.get(PFX + 'waopen2') || 'null'); } catch (e) { open = null; }
  if (!Array.isArray(open)) open = [];
  const listHtml = `<div class="lst blst">${waHtml(open, cur)}</div>`;
  const parts = eps[cur].boards.map((b, i) => ({ key: cur + '/' + b, alt: cur + ' 板書' + (i + 1) }));
  const has = LIST.map(e => e.num), k = has.indexOf(cur), me = LIST.find(x => x.num === cur);
  const chev = d => `<svg viewBox="0 0 24 24"><path d="${d ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'}"/></svg>`;
  const epbar = `<div class="epbar"><button class="epn" data-open="${has[k - 1] || ''}" ${k > 0 ? '' : 'disabled'} aria-label="前の講">${chev(0)}</button><div class="ept"><b>${cur}　${esc(eps[cur].title)}</b><small>第${eps[cur].wa}話 ${esc(eps[cur].chap || '')}</small></div><button class="epn" data-open="${has[k + 1] || ''}" ${k < has.length - 1 ? '' : 'disabled'} aria-label="次の講">${chev(1)}</button>${me ? ytb(me) : ''}</div>`;
  // 上：今の回のバーと黒板（画面の上に固定）　下：話の一覧（ここだけスクロール）
  $('stage').innerHTML = `<div class="bfix"><div class="bfixin">` + epbar + (parts.length ? `<div class="boards" id="boards">${parts.map(p => `<figure><img ${isrc(p.key)} alt="${esc(p.alt)}"></figure>`).join('')}</div>
    <div class="bnav"><button id="bprev" aria-label="前の板書">${chev(0)}</button><span id="bpos">1／${parts.length}</span><button id="bnext" aria-label="次の板書">${chev(1)}</button></div>` : '<p class="note">この講の板書はまだありません。</p>') +
    `</div></div>` + listHtml;
  const keepY = fn => { const y = window.scrollY; fn(); window.scrollTo({ top: y }); };
  // 固定した黒板の高さ（話の見出しを、そのすぐ下に残すため）
  const fx = $('stage').querySelector('.bfix');
  const setH = () => { if (fx.isConnected) document.documentElement.style.setProperty('--bfixh', (getComputedStyle(fx).position === 'sticky' ? fx.offsetHeight : 0) + 'px'); };
  setH(); if (window.ResizeObserver) new ResizeObserver(setH).observe(fx);
  $('stage').querySelectorAll('[data-wa]').forEach(bt => bt.onclick = () => { const w = +bt.dataset.wa; open = open.includes(w) ? open.filter(x => x !== w) : open.concat(w); ls.set(PFX + 'waopen2', JSON.stringify(open)); keepY(renderBoard); });
  $('stage').querySelectorAll('[data-open]').forEach(bt => bt.onclick = () => { if (bt.dataset.open) keepY(() => goDeck(bt.dataset.open)); });
  $('stage').querySelectorAll('[data-read]').forEach(bt => bt.onclick = () => { goDeck(bt.dataset.read, 'read'); window.scrollTo({ top: 0 }); });
  if (!parts.length) return;
  const bx = $('boards'), pos = () => Math.round(bx.scrollLeft / bx.clientWidth);
  const key = PFX + 'bpos-' + deck;
  bx.addEventListener('scroll', () => { $('bpos').textContent = (pos() + 1) + '／' + parts.length; ls.set(key, String(pos())); });
  const to = i => bx.scrollTo({ left: Math.max(0, Math.min(parts.length - 1, i)) * bx.clientWidth, behavior: 'smooth' });
  $('bprev').onclick = () => to(pos() - 1); $('bnext').onclick = () => to(pos() + 1);
  const p = +ls.get(key) || 0; if (p) requestAnimationFrame(() => { bx.scrollLeft = p * bx.clientWidth; });
}
const capOf = x => (x.cap || '').replace(/^図\d+[\s\u3000]*/, '');
// 答えに場所や実物が入っている問いに付ける、地図・写真（答えを見たあとに出す）
// 写真のクレジット（作者・ライセンス・出典）。出典の語は、もとの写真のページへの入口
const crHtml = x => x.cr ? `<small>${x.u ? esc(x.cr).replace('出典：Wikimedia Commons', `出典：<a href="${esc(x.u)}" target="_blank" rel="noopener">Wikimedia Commons</a>`) : esc(x.cr)}</small>` : '';
const figHtml = c => (c.fg || []).map(x => `<figure class="afig"><img${x.ph ? ' class="pi"' : ''} ${isrc(c.num + '/' + x.src)} alt="${esc(capOf(x))}" loading="lazy" data-zoom><figcaption>${x.ph ? '' : '地図：'}${esc(capOf(x))}${x.lb && x.lb.length ? `（${x.lb.map(esc).join('・')}）` : ''}${crHtml(x)}</figcaption></figure>`).join('');
function blocks(num, bs, open) {
  let out = '', ul = false;
  for (const b of bs) {
    if (b.t !== 'li' && ul) { out += '</ul>'; ul = false; }
    if (b.t === 'h2' || b.t === 'h3') out += `<h4>${b.h}</h4>`;
    else if (b.t === 'p') out += `<p>${b.h}</p>`;
    else if (b.t === 'note') out += `<p class="sm">${b.h}</p>`;
    else if (b.t === 'bk') out += `<div class="bk"><span class="bkt">この節の要点</span>${b.ls.map(x => `<p>${x}</p>`).join('')}</div>`;   // 節ごとの、板書レベルの数行（板書メモ/<番号>.md）
    else if (b.t === 'li') { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${b.h}${b.wh ? whChip(b.wh) : ''}${b.pq ? pqChip(b.pq) : ''}</li>`; }
    else if (b.t === 'img' && /^ws_filled/.test(b.src)) out += wsf(isrc(num + '/' + b.src));
    else if (b.t === 'img' && b.ref) out += `<details class="mapref"${open ? ' open' : ''}><summary>地図で場所を確かめる<span>${b.lb.map(esc).join('・')}</span></summary><figure><img ${isrc(num + '/' + b.src)} alt="${esc(capOf(b))}" loading="lazy" data-zoom></figure></details>`;   // その節に出てくる場所の地図（tools/figs.py が付ける）。要点タブでは閉じておき、問題から開くノートでは開いておく
    else if (b.t === 'img' && b.ph) out += `<figure class="phf"><img ${isrc(num + '/' + b.src)} alt="${esc(b.cap)}" loading="lazy" data-zoom><figcaption>${esc(b.cap)}${crHtml(b)}</figcaption></figure>`;
    else if (b.t === 'img') out += `<figure><img ${isrc(num + '/' + b.src)} alt="${b.cap ? esc(strip(b.cap)) : '図'}" loading="lazy" data-zoom>${b.cap ? `<figcaption>${b.cap}</figcaption>` : ''}</figure>`;
    else if (b.t === 'lock') out += SKEY ? wsf(`data-sec="wsf/${num}/${b.src}" src="${BLANK}"`) : `<p class="sm">🔒 この部分は合言葉を入れると表示されます。<button data-unlock="1" style="font:inherit;font-size:13px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);min-height:36px;padding:0 10px;cursor:pointer">合言葉を入れる</button></p>`;
    else if (b.t === 'table') out += `<div class="scroll"><table${b.rows.length > 1 && b.rows[0].length <= 3 && b.rows[0].every(x => /^<b>.*<\/b>$/.test(x)) ? ' class="stk"' : ''}>${b.rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;
  }
  return out + (ul ? '</ul>' : '');
}
const wsf = at => `<div class="wsbar"><button data-wsfbig>${ls.get(PFX + 'wsbig') === '1' ? '元の大きさ' : 'もっと大きく'}</button></div><div class="wsw wsf${ls.get(PFX + 'wsbig') === '1' ? ' big' : ''}"><img ${at} alt="授業プリント（完成版）"></div>`;
function bindWsf(root) { root.querySelectorAll('[data-wsfbig]').forEach(b => b.onclick = () => { const on = ls.get(PFX + 'wsbig') !== '1'; ls.set(PFX + 'wsbig', on ? '1' : '0'); root.querySelectorAll('.wsf').forEach(w => w.classList.toggle('big', on)); root.querySelectorAll('[data-wsfbig]').forEach(x => x.textContent = on ? '元の大きさ' : 'もっと大きく'); }); }
// 要点タブでは過去問の問題そのものは出ない（問題タブで解く）。問題の説明文を出すと何の話かわからないので、
// 「正しい文」の箇条書きがある見出しのまとまりだけを残す。箇条書きの前の説明文も出さない
function kakoRead(bs) {
  const groups = []; let g = null;
  for (const b of bs) { if (b.t === 'h2' || b.t === 'h3') { g = [b]; groups.push(g); } else if (g) g.push(b); }
  return groups.filter(x => x.some(b => b.t === 'li')).flatMap(x => { const k = x.findIndex(b => b.t === 'li'); return [x[0], ...x.slice(k).filter(b => b.t === 'li' || b.t === 'p')]; });
}
// 講ごとに後から読み込むもの（授業内容・授業プリント）。外のサイト版では1つずつ暗号化してあり、合言葉で開く
const NOTE = {}, WSD = {};   // 番号 → 'ing'（読み込み中）'ok' 'ng'
const lrow = n => (LIST || []).find(x => x.num === n) || {};
const needNote = n => { const e = eps[n]; return e.stub ? !!lrow(n).note : e.sections.some(s => s.lock); };
async function secJson(name) {
  const r = await fetch('enc/' + name + '.bin', { cache: 'no-cache' }); if (!r.ok) throw new Error('no file');
  const buf = new Uint8Array(await r.arrayBuffer());
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, SKEY, buf.slice(12))));
}
// 教材（Word）がまだない講の授業内容と、全講のプリントは、話ごとのまとまりで置いてある（1回読めば、その話の講はすぐ出る）
const BUND = {};
const w2 = wa => 'w' + String(wa).padStart(2, '0');
const once = (k, f) => BUND[k] || (BUND[k] = f().catch(e => { delete BUND[k]; throw e; }));
const bund = (kind, wa) => once(kind + '_' + w2(wa), () => SECRET ? secJson(kind + '_' + w2(wa)) : getf('data/' + kind + '/' + w2(wa) + '.json').then(r => r.json()));
async function loadNote(n) {
  if (NOTE[n] || !needNote(n) || (SECRET && !UNLOCKED)) return;
  NOTE[n] = 'ing';
  try {
    const e = eps[n];
    if (e.stub) { const d = (await bund('note', e.wa))[n]; if (!d) throw new Error('no note'); e.sections = d.sections; }
    else (await secJson('note_' + n)).sections.forEach(x => { const t = e.sections.find(y => y.lock && y.title === x.title); if (t) { t.blocks = x.blocks; delete t.lock; } });
    NOTE[n] = 'ok';
  } catch (err) { NOTE[n] = 'ng'; }
  if (deck === n && tab === 'read') { const y = window.scrollY; renderRead(); window.scrollTo({ top: y }); }
}
async function loadWs(n) {
  if (WSD[n] || !lrow(n).ws || (SECRET && !UNLOCKED)) return;
  WSD[n] = 'ing';
  try {
    const wa = eps[n].wa, w = { ...(await bund('ws', wa))[n] }; if (!w.w) throw new Error('no ws');
    // 画像: 外のサイト版は講ごとに暗号化したファイル、Claude の中の版は話ごとのまとまり（.pack）から切り出す
    w.src = SECRET ? await secUrl('ws/' + n + '.png') : 'data:image/png;base64,' + w.img; delete w.img;
    eps[n].ws = w; WSD[n] = 'ok';
  } catch (err) { WSD[n] = 'ng'; }
  if (deck === n && tab === 'ws') renderWs();
}
function renderRead() {
  const n = deck, e = eps[n], need = needNote(n);
  if (need && !NOTE[n]) loadNote(n);
  const st = !need || NOTE[n] === 'ok' ? '' : SECRET && !UNLOCKED ? 'lock' : NOTE[n] === 'ng' ? 'ng' : 'ing';
  const wait = st === 'lock' ? '<p class="sm">🔒 授業内容は合言葉を入れると表示されます。<button data-unlock="1" style="font:inherit;font-size:13px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);min-height:36px;padding:0 10px;cursor:pointer">合言葉を入れる</button></p>'
    : st === 'ng' ? '<p class="note">授業内容を読み込めませんでした。電波のよい所で開き直してください。</p>' : st === 'ing' ? '<p class="note">授業内容を読み込んでいます…</p>' : '';
  const secs = e.sections.filter(s => !/確認問題|センター試験レベル|一問一答|語句記述/.test(s.title)).map(s => /過去問/.test(s.title) ? { ...s, num: n, blocks: kakoRead(s.blocks) } : { ...s, num: n }).filter(s => s.blocks.length || s.lock);
  if (!secs.length) { $('stage').innerHTML = wait || '<p class="note">この講の授業内容は、まだ入っていません。順に入れています。上の赤いボタンで動画を、下の「プリント」で授業プリントを見られます。</p>'; return; }
  // 問題の章を除くと ①③⑤ と番号が飛ぶので、見出しの丸数字は出さない
  const name = t => t.replace(/^[①-⑳]\s*/, '');
  const wh = secs.some(s => s.blocks.some(b => b.t === 'h2' && /世界遺産/.test(b.h)));
  $('stage').innerHTML = `<div class="toc">${secs.map((s, i) => `<button data-sec="${i}">${esc(name(s.title).replace(/（.*$/, '').replace(/^センター試験の/, ''))}</button>${i === 0 && wh ? '<button data-wh="1">世界遺産</button>' : ''}`).join('')}</div>
    <div class="read">${secs.map((s, i) => `<h3 id="sec${i}">${esc(name(s.title))}</h3>${s.lock ? wait : blocks(s.num, s.blocks)}`).join('')}</div>`;
  // 見出しが画面の上端（iPhoneでは時計の下のぼやける所）に隠れないよう、少し下に止める
  const sa = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const top = el => window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - document.querySelector('.safetop').offsetHeight - (sa ? 24 : 14)) });
  $('stage').querySelectorAll('[data-sec]').forEach(b => b.onclick = () => top($('sec' + b.dataset.sec)));
  const wb = $('stage').querySelector('[data-wh]'); if (wb) wb.onclick = () => { const h = [...$('stage').querySelectorAll('.read h4')].find(x => /世界遺産/.test(x.textContent)); if (h) top(h); };
  bindWsf($('stage')); fillSec($('stage'));
}

// ===== 合言葉で開く部分（外のサイト版だけ：過去問の全文と授業プリント） =====
let SECRET = null, UNLOCKED = false, SKEY = null; const SIMG = {};
// 過去問の図・原本ページ：外のサイト版では1枚ずつ暗号化してあるので、必要な分だけ読み込んで復号する
function secUrl(path) {
  // 同じ画像を同時に2回たのまれても、読み込みは1回にする（読み込み中の約束を覚えておく）
  return SIMG[path] || (SIMG[path] = (async () => {
    const r = await fetch('enc/' + path.replace(/\//g, '_') + '.bin'); if (!r.ok) throw new Error('no file');
    const buf = new Uint8Array(await r.arrayBuffer());
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, SKEY, buf.slice(12));
    return URL.createObjectURL(new Blob([pt], { type: 'image/png' }));
  })().catch(e => { delete SIMG[path]; throw e; }));
}
function fillSec(root) { root.querySelectorAll('img[data-sec]').forEach(async im => { try { im.src = await secUrl(im.dataset.sec); } catch (e) { im.alt = '画像を読み込めませんでした。'; } }); }
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const pimg = name => SECRET ? `data-sec="past/${name}" src="${BLANK}"` : isrc('past/' + name);
// Claude版は1つの版に置けるファイルの数に上限があるので、画像を講ごと・年度ごとに1つのファイルにまとめてある（data/im/）。
// IMB があるときだけこの道を通る。外のサイト版と手元の確認用は、これまでどおり1枚ずつ読む。
let IMB = null; const imc = new Map();
const isrc = key => IMB ? `data-im="${key}" src="${BLANK}"` : `src="img/${key}"`;
function imLoad(b) {
  if (!imc.has(b)) {
    const p = getf('data/im/' + b + '.json').then(r => { if (!r.ok) throw new Error('no file'); return r.json(); });
    p.catch(() => imc.delete(b)); imc.set(b, p);
    if (imc.size > 5) imc.delete(imc.keys().next().value);
  }
  return imc.get(b);
}
function fillIm(root) {
  if (!IMB || root.nodeType !== 1) return;
  (root.matches('img[data-im]') ? [root] : root.querySelectorAll('img[data-im]')).forEach(async im => {
    if (im.dataset.imq) return; im.dataset.imq = '1';
    const k = im.dataset.im;
    try { const d = (await imLoad(IMB[k] || k.split('/')[0]))[k]; if (!d) throw new Error('no image'); im.src = d; im.removeAttribute('data-im'); }
    catch (e) { im.alt = '画像を読み込めませんでした。'; im.removeAttribute('data-imq'); }
  });
}
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function unlock(pass) {
  try {
    // 合言葉から鍵を作る計算は重い（わざと遅くしてある）ので、1回できたら鍵をこの端末に覚えておき、次からはそれを使う
    const dec = async k => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(SECRET.iv) }, k, b64(SECRET.ct))));
    const imp = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const ck = ls.get(PFX + 'key') || '', tag = SECRET.salt + ':';
    let key = null, d = null;
    if (ck.startsWith(tag) && pass === ls.get(PFX + 'pass')) try { key = await imp(b64(ck.slice(tag.length))); d = await dec(key); } catch (e) { d = null; }
    if (!d) {
      const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
      const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64(SECRET.salt), iterations: SECRET.iter, hash: 'SHA-256' }, km, 256));
      key = await imp(raw); d = await dec(key);
      ls.set(PFX + 'key', tag + btoa(String.fromCharCode(...raw)));
    }
    SKEY = key;
    for (const [n, qs] of Object.entries(d.q || {})) if (eps[n]) { const have = new Set(eps[n].questions.map(q => q.id)); eps[n].questions.push(...qs.filter(q => !have.has(q.id))); }
    for (const [n, w] of Object.entries(d.ws || {})) if (eps[n]) eps[n].ws = { ...w, src: URL.createObjectURL(new Blob([b64(w.data)], { type: 'image/png' })) };
    for (const [k, v] of Object.entries(d.img || {})) SIMG[k] = URL.createObjectURL(new Blob([b64(v)], { type: 'image/png' }));
    if (d.past) setPast(d.past); if (d.lead) LEADS = d.lead;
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

// プリントの下に出す注記: 今の教科書・現状に合わせた直し（fix）と、教材づくりで付けた注記（note）。データは tools/ws_fix.py が入れる
const wsFx = w => { const f = (w.fx || []).filter(x => x.k === 'fix'), n = (w.fx || []).filter(x => x.k === 'note');
  return (f.length ? `<div class="wsfx"><h4>今の教科書・現状に合わせた直し</h4><ul>${f.map(x => `<li>${esc(x.t)}</li>`).join('')}</ul></div>` : '') +
    (n.length ? `<div class="wsfx nt"><h4>このプリントの注記</h4>${n.map(x => `<p>${esc(x.t)}</p>`).join('')}</div>` : ''); };
function renderWs() {
  const n = deck, w = eps[n].ws;
  if (!w) {
    if (!lrow(n).ws) { $('stage').innerHTML = '<p class="note">この講の授業プリントはありません。</p>'; return; }
    if (SECRET && !UNLOCKED) return lockForm('授業プリントは合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。');
    loadWs(n);
    $('stage').innerHTML = `<p class="note">${WSD[n] === 'ng' ? '授業プリントを読み込めませんでした。電波のよい所で開き直してください。' : '授業プリントを読み込んでいます…'}</p>`; return;
  }
  const big = ls.get(PFX + 'wsbig') === '1', any = w.boxes.length > 0;
  $('stage').innerHTML = `<div class="wsbar">${any ? '<button id="wsall">全部表示</button><button id="wshide">全部かくす</button>' : ''}<button id="wsbig">${big ? '元の大きさ' : 'もっと大きく'}</button><span>${any ? '空欄を押すと答えが出ます。もう一度押すと隠れます。' : 'この講のプリントは、答えがまだ入っていません（空欄のままです）。'}「もっと大きく」では横にずらして読みます。${w.boxes.some(b => b.c) ? '<b class="fxk">青い字</b>は、今の教科書に合わせて直した答えです（説明はプリントの下）。' : ''}</span></div>` +
    `<div class="wsw${big ? ' big' : ''}"><div class="ws" data-w="${w.w}"><img src="${w.src}" alt="${n} 授業プリント">${w.boxes.map((b, i) => `<button${b.c ? ' class="fx"' : ''} style="left:${b.x / w.w * 100}%;top:${b.y / w.h * 100}%;width:${b.w / w.w * 100}%;height:${b.h / w.h * 100}%${b.s ? ';font-size:calc(var(--wsf,11px)*' + b.s + ')' : ''}" aria-label="空欄${i + 1}"><span>${esc(b.a)}</span></button>`).join('')}</div></div>` + wsFx(w);
  const fit = () => document.querySelectorAll('.ws').forEach(el => el.style.setProperty('--wsf', (el.clientWidth / +el.dataset.w * 11.5) + 'px'));
  fit(); new ResizeObserver(fit).observe($('stage'));
  $('stage').querySelectorAll('.ws button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('wsbig').onclick = () => { ls.set(PFX + 'wsbig', ls.get(PFX + 'wsbig') === '1' ? '0' : '1'); renderWs(); };
  if (any) { $('wsall').onclick = () => $('stage').querySelectorAll('.ws button').forEach(b => b.classList.add('on'));
    $('wshide').onclick = () => $('stage').querySelectorAll('.ws button').forEach(b => b.classList.remove('on')); }
}

const pastLocked = () => !PAST.length && !!SECRET && !UNLOCKED;
const toPick = () => { saveSess(); setSel(''); render(); window.scrollTo({ top: 0 }); };
function render() {
  if (!deck || !eps[deck]) deck = idx[0].num;
  loadSel(); drawBars();
  if (tab === 'board') renderBoard();
  else if (tab === 'read') renderRead();
  else if (tab === 'ws') renderWs();
  else if (!sel) renderPick();
  else if (sel[0] === 'y' && pastLocked()) lockForm('過去問は合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。');
  else if (!items().length && sel !== 'due') { $('stage').innerHTML = '<div class="end"><p>この範囲の問題は、まだありません。</p><div class="actions"><button class="btn back2" id="toPick">一覧にもどる</button></div></div>'; $('toPick').onclick = toPick; }
  else openRun();
}

// ===== 操作 =====
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-tab],[data-pick],[data-fmt],[data-zoom],[data-unlock],[data-bk],[data-whn],[data-pq]'); if (!t) return;
  if (t.dataset.pq) { if ($('qsheet')) openPq(t.dataset.pq.split(','), t.closest('li')); return; }
  if (t.dataset.whn) { openWh(t.dataset.whn); return; }
  if (t.dataset.bk) { openBackup(); return; }
  if (t.dataset.unlock) { lockForm('授業内容、授業プリント、過去問の問題文と解説は合言葉で守っています。この端末で一度入れれば、次からは自動で開きます。'); return; }
  if (t.dataset.pick) { if (t.disabled) return; saveSess(); if (t.dataset.fmt) { fmt = t.dataset.fmt; ls.set(PFX + 'fmt', fmt); } const v = t.dataset.pick; if (eps[v]) deck = v; setSel(v); saveView(); hideConfirm(); render(); window.scrollTo({ top: 0 }); }
  else if (t.dataset.fmt) { if (t.dataset.fmt === fmt) return; saveSess(); fmt = t.dataset.fmt; ls.set(PFX + 'fmt', fmt); hideConfirm(); render(); }   // 答え方を変えると、その答え方の続き（なければ新しい10問）に切り替わる
  else if (t.dataset.tab) { saveSess(); tab = t.dataset.tab; saveView(); hideConfirm(); render(); }
  else if (t.dataset.zoom !== undefined) { $('zimg').src = t.src; $('zimg').alt = t.alt; $('zoom').className = 'zoom on'; $('zbig').textContent = '拡大'; $('zclose').focus(); }
});
$('qback').onclick = toPick;
document.documentElement.style.setProperty('--fs', '17px');   // 文字の大きさは「中」で統一（選ぶ部品はなくした）
const hideConfirm = () => { $('confirm').hidden = true; };
$('reset').onclick = () => { $('cmsg').textContent = `「${selName().replace(/\u3000/g, ' ')}」の${tab === 'ichi' ? (fmt === 'qa' ? '一問一答（選択肢なし）' : '4択') : TABN[tab]}の記録を消しますか？`; $('confirm').hidden = false; };
$('cno').onclick = hideConfirm;
$('cyes').onclick = () => { items().forEach(x => delete srs[rk(x.id)]); saveSrs(); hideConfirm(); setSel(sel); start(defMode()); };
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

// データは毎回サーバーに確かめて読む（更新したのに古い内容が出るのを防ぐ。変わっていなければ通信はごくわずか）
const getf = u => fetch(u, { cache: 'no-cache' }).catch(() => fetch(u));
getf('data/index.json').then(r => r.json()).then(async d => {
  idx = d;
  // ほかのファイルも同時に取りにいく（1つずつ待つと、その分だけ開くのが遅くなる）
  const jget = u => getf(u).then(r => r.ok ? r.json() : null).catch(() => null);
  const side = ['data/list.json', 'data/wh.json', 'data/past.json', 'data/pastlead.json', 'secret.json'].map(jget);
  // 講のデータ: 話ごとに1つにまとめたファイル（data/ep/w09.json、目印は index.json の ep）があればそれを読む。200講でも読むファイルは20で済む
  await Promise.all([...new Set(idx.filter(e => e.ep).map(e => e.wa))].map(async w => { const b = await jget('data/ep/' + w2(w) + '.json'); if (b) Object.assign(eps, b); }));
  await Promise.all(idx.filter(e => !eps[e.num]).map(async e => { eps[e.num] = await (await getf('data/' + e.num + '.json')).json(); }));
  const [L, W, P, PL, S] = await Promise.all(side);
  LIST = L;
  if (!Array.isArray(LIST) || !LIST.length) LIST = idx.map(e => ({ num: e.num, wa: e.wa, title: e.title, yt: e.yt, has: true, chap: e.chap }));
  // 教材（Word）がまだない講も開けるように、入れ物だけ作る（授業内容とプリントは開いたときに読み込む）
  LIST.forEach(x => { if (!eps[x.num]) eps[x.num] = { num: x.num, wa: x.wa, chap: x.chap, title: x.title, yt: x.yt, boards: [], ws: null, sections: [], questions: [], cards: [], stub: true }; });
  if (W) WH = W;
  try { if (P) setPast(P); } catch (e) {}
  if (PL) LEADS = PL;
  try { if (S && S.ct) { SECRET = S; const p = ls.get(PFX + 'pass'); if (p) await unlock(p); } } catch (e) {}
  if (!SECRET) try { const r = await getf('data/im/index.json'); if (r.ok) { IMB = await r.json(); new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(fillIm))).observe(document.body, { childList: true, subtree: true }); fillIm(document.body); } } catch (e) {}
  restoreView(); render(); fromHash();
}).catch(() => { $('stage').innerHTML = '<p>データを読み込めませんでした。ページを開き直してください。</p>'; });
}

// キーボードを出している間は下のタブを隠す（iPhoneで画面の途中に浮くため）
document.addEventListener('focusin', e => { if (e.target.matches('input[type=text],input[type=password],textarea')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => document.body.classList.remove('kb'));
