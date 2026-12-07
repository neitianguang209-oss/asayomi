// 起動・上のバー・下のタブ(今日／ニュース／雑学／マナー／学問)・画面の行き来・キーボードとスワイプ
import * as store from './store.js';
import { h, isDate, debounce, jDate } from './util.js';
import { setRouter, go, replace, back } from './nav.js';
import { renderTrivia, triviaArticle } from './trivia.js';
import { renderNews, newsArticle, flowPage } from './news.js';
import { reviewPage } from './review.js';
import { searchPage, presetSearch } from './search.js';
import { unreadPage } from './unread.js';
import { mePage } from './me.js';
import { renderManner, renderStudy } from './manner.js';
import { renderHome } from './home.js';
import { onListen, currentKey, isPlaying, toggle as togglePlay } from './listen.js';
import { showLayer, closeLayer, hasLayer, currentLayer, closeSheet, xButton, toast } from './ui.js';
import { icon } from './art.js';

const viewEl = document.getElementById('view');
// 開いたときはいつも「今日」から(朝ひらいて ▶ を押すだけで済むように)
const app = { mode: 'today', date: { trivia: null, news: null }, baseKey: '', ver: 0, dirty: false, article: null };
const MODES = ['today', 'news', 'trivia', 'manner', 'study'];

/* ---------- 上のバーと下のタブ ---------- */
const bar = { seg: {} };
const TABS = [['today', '今日', 'home'], ['news', 'ニュース', 'paper'], ['trivia', '雑学', 'bulb'], ['manner', 'マナー', 'bow'], ['study', '学問', 'book']];
function buildBar() {
  const el = document.getElementById('bar');
  el.append(h('div', { class: 'bar-in' },
    h('button', { class: 'brandb', type: 'button', onclick: () => { replace('#/today'); window.scrollTo(0, 0); } }, 'あさよみ'),
    h('div', { class: 'bar-r' },
      h('button', { class: 'ib', type: 'button', 'aria-label': '振り返り', title: '振り返り', onclick: () => go('#/review') }, icon('cards')),
      h('button', { class: 'ib', type: 'button', 'aria-label': 'さがす', title: 'さがす(/)', onclick: () => { presetSearch('all'); go('#/search'); } }, icon('search')),
      h('button', { class: 'ib', type: 'button', 'aria-label': 'きろく・設定', title: 'きろく・設定', onclick: () => go('#/me') }, icon('me')))));
  // 下のタブ(親指で届く所に)
  const nav = h('nav', { class: 'tabbar', role: 'tablist', 'aria-label': '今日・ニュース・雑学・マナー・学問の切り替え' });
  for (const [mode, label, ic] of TABS) {
    const b = h('button', { type: 'button', role: 'tab' }, h('span', { class: 'tbi' }, icon(ic, 22)), h('span', { class: 'tbl' }, label));
    b.addEventListener('click', () => {
      if (hasLayer()) closeLayer();
      if (app.mode === mode && location.hash.split('/').length <= 2) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      replace('#/' + mode);
      window.scrollTo(0, 0);
    });
    bar.seg[mode] = b;
    nav.append(b);
  }
  document.body.append(nav);
}
function paintBar() {
  for (const [mode] of TABS) {
    const b = bar.seg[mode];
    b.setAttribute('aria-selected', String(app.mode === mode));
    // まだ1本も読んでいない最新分があれば赤い点(今日のタブは、今日の分にまだの記事があれば)
    let fresh;
    if (mode === 'today') fresh = app.mode !== 'today' && ['news', 'trivia', 'manner', 'study'].some((k) => { const d = store.latest(k); return d && store.readCount(k, d) < store.itemsOf(k, d).length; });
    else { const latest = store.latest(mode); fresh = app.mode !== mode && latest && store.readCount(mode, latest) === 0; }
    const ic = b.querySelector('.tbi');
    const dot = ic.querySelector('i');
    if (fresh && !dot) ic.append(h('i', { 'aria-label': '未読あり' }));
    if (!fresh && dot) dot.remove();
  }
}

/* ---------- 一覧(下の層) ---------- */
let baseSeq = 0;
async function renderBase() {
  const kind = app.mode;
  if (kind === 'today') {
    const key = 'today|' + app.ver;
    if (key === app.baseKey) return;
    ++baseSeq;
    const same = app.baseKey.startsWith('today|');
    const y = window.scrollY;
    app.baseKey = key;
    app.dirty = false;
    document.body.classList.remove('m-news');
    renderHome(viewEl);
    if (same) window.scrollTo(0, y);
    return;
  }
  if (kind === 'manner' || kind === 'study') { // マナー帳・学問ノートは日付で分けない
    const sd = app.date[kind] && store.dayOf(kind, app.date[kind]) ? app.date[kind] : '';
    const key = kind + '|' + sd + '|' + app.ver;
    if (key === app.baseKey) return;
    ++baseSeq;
    app.baseKey = key;
    app.dirty = false;
    document.body.classList.remove('m-news');
    (kind === 'manner' ? renderManner : renderStudy)(viewEl, sd);
    return;
  }
  const want = app.date[kind];
  const date = want && store.dayOf(kind, want) ? want : store.latest(kind);
  const key = kind + '|' + date + '|' + app.ver;
  if (key === app.baseKey) return;
  const samePlace = app.baseKey.split('|').slice(0, 2).join('|') === kind + '|' + date;
  const seq = ++baseSeq;
  if (date) await store.ensureArt(kind, date);
  if (seq !== baseSeq) return;
  const y = window.scrollY;
  app.baseKey = key;
  app.dirty = false;
  document.body.classList.toggle('m-news', kind === 'news');
  (kind === 'trivia' ? renderTrivia : renderNews)(viewEl, date);
  if (samePlace) window.scrollTo(0, y);
}
function refreshBase(why) {
  // 「今日」は既読や聞いた位置の変化を自分で描き直すので、記録が変わっただけなら作り直さない
  if (why === 'state' && app.mode === 'today' && !hasLayer()) { paintBar(); return; }
  app.ver++;
  if (hasLayer()) app.dirty = true; // 記事などを開いている間は裏で描き直さない
  else renderBase();
  paintBar();
}

/* ---------- 行き先を決める ---------- */
function parseHash() {
  const s = location.hash.replace(/^#\/?/, '');
  const old = /^d(\d{4})(\d{2})(\d{2})n(\d+)$/.exec(s); // 以前の雑学ページのリンクの形
  if (old) return ['trivia', old[1] + '-' + old[2] + '-' + old[3], old[4]];
  return s.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch (e) { return x; } });
}
function missingPage(kind, date) {
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('div', { class: 'pbar' }, h('h1', null, '見つかりません'), xButton(() => back('#/' + kind))),
    h('div', { class: 'empty' }, (isDate(date) ? jDate(date) + 'の' : 'リンク先の') + ({ trivia: '雑学', news: 'ニュース', manner: 'マナー', study: '学問' }[kind] || '記事') + 'が見つかりませんでした。', h('br'),
      '通信できる所でもう一度ひらくと出てくるかもしれません。')));
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const p = parseHash();
  const head = p[0];

  if ((head === 'manner' || head === 'study') && p[2] && isDate(p[1])) {
    // マナー・学問の記事(雑学と同じ形で出す)。下は帳面のまま
    if (!app.baseKey) { app.mode = head; renderBase(); }
    const n = parseInt(p[2], 10);
    if (!store.item(head, p[1], n)) await store.fetchDay(head, p[1]);
    await store.ensureArt(head, p[1]);
    if (seq !== routeSeq) return;
    const it = store.item(head, p[1], n);
    if (!it) { showLayer(missingPage(head, p[1]), 'in-u'); paintBar(); return; }
    store.markRead(it);
    showLayer(triviaArticle(it), app.article ? '' : 'in-r');
    app.article = it;
    paintBar();
    return;
  }
  app.article = null;
  if (head === 'trivia' || head === 'news') {
    if (p[2] && isDate(p[1])) {
      // 記事。下の一覧はそのまま(まだ何も出していなければ、その種類の最新を出しておく)
      if (!app.baseKey) { app.mode = head; renderBase(); }
      const n = parseInt(p[2], 10);
      if (!store.item(head, p[1], n)) await store.fetchDay(head, p[1]);
      await store.ensureArt(head, p[1]);
      if (seq !== routeSeq) return;
      const it = store.item(head, p[1], n);
      if (!it) { showLayer(missingPage(head, p[1]), 'in-u'); paintBar(); return; }
      store.markRead(it); // 先に既読にする(下のボタンに「復習に入った」ことを出すため)
      showLayer(head === 'trivia' ? triviaArticle(it) : newsArticle(it), head === 'trivia' ? 'in-r' : 'in-u');
      app.article = it;
      paintBar();
      return;
    }
    app.mode = head;
    try { localStorage.setItem('asayomi:mode', head); } catch (e) { /* 覚えられなくても動く */ }
    app.date[head] = isDate(p[1]) ? p[1] : null;
    closeLayer();
    await renderBase();
    paintBar();
    return;
  }

  if (head === 'today') {
    app.mode = 'today';
    closeLayer();
    await renderBase();
    paintBar();
    return;
  }
  if (head === 'manner' || head === 'study') {
    app.date[head] = isDate(p[1]) ? p[1] : null;
    app.mode = head;
    try { localStorage.setItem('asayomi:mode', head); } catch (e) { /* 覚えられなくても動く */ }
    closeLayer();
    await renderBase();
    paintBar();
    return;
  }

  const pages = {
    review: () => reviewPage(),
    search: () => {
      if (p[1]) { presetSearch(p[1], p[2], p[3]); history.replaceState(history.state, '', '#/search'); }
      return searchPage();
    },
    me: () => mePage(),
    unread: () => unreadPage(),
    flow: () => flowPage(p[1] || ''),
  };
  if (pages[head]) {
    if (!app.baseKey) renderBase();
    showLayer(pages[head](), 'in-u');
    paintBar();
    return;
  }

  // 何も指定がない: 今日
  app.mode = 'today';
  history.replaceState(history.state, '', '#/today');
  closeLayer();
  await renderBase();
  paintBar();
}

/* ---------- 起動 ---------- */
let lastRefresh = 0;
function refresh(force) {
  if (!force && Date.now() - lastRefresh < 60000) return;
  lastRefresh = Date.now();
  store.pull();
  store.syncState();
}

async function boot() {
  // 合言葉がまだの端末では、開いたときに知らせる
  if (!store.getPass()) setTimeout(() => toast('使った記録の同期には合言葉が必要です(設定の「同期の合言葉」で入れてください)'), 2500);
  buildBar();
  viewEl.append(h('div', { class: 'boot' }, h('div', { class: 'spin' }), '読み込んでいます…'));
  await store.init();
  store.on('content', refreshBase);
  store.on('state', debounce(() => refreshBase('state'), 200));
  setRouter(route);
  if (!store.latest('trivia') && !store.latest('news') && !store.latest('manner') && !store.latest('study')) {
    // はじめて開いた端末: 最新の1日分だけ先に取ってすぐ出す(残りは裏で取り込む)
    await Promise.all([store.quick('trivia'), store.quick('news'), store.quick('manner'), store.quick('study')]);
  }
  await route();
  refresh(true);
  followListening();
  keys();
  swipes();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(false); });
  window.addEventListener('focus', () => refresh(false));
  window.addEventListener('online', () => refresh(true));
  setInterval(() => { if (document.visibilityState === 'visible') refresh(false); }, 10 * 60 * 1000);
}
boot();

/* ---------- 聞いている記事に画面もついていく ---------- */
// 記事を開いたまま聞いていて、次の記事へ進んだら、開いている記事も次へ替える(読みながら聞ける)
function followListening() {
  let prev = currentKey();
  onListen(() => {
    const now = currentKey();
    if (now === prev) return;
    const was = prev;
    prev = now;
    const a = app.article;
    if (!now || !was || !a || !isPlaying() || !hasLayer()) return;
    if (a.kind + ':' + a.date + ':' + a.n !== was) return;
    if (document.querySelector('.sheet-wrap')) return; // 質問などのシートを開いている間は替えない
    const [k, d, n] = now.split(':');
    replace('#/' + k + '/' + d + '/' + n);
  });
}

/* ---------- 記事の前後(キーボード・スワイプ) ---------- */
function stepArticle(dir) {
  const a = app.article;
  if (!a || !hasLayer()) return false;
  const items = store.itemsOf(a.kind, a.date);
  const i = items.indexOf(a);
  const nx = items[i + dir];
  if (!nx) { toast(dir > 0 ? 'この日の最後の記事です' : 'この日の最初の記事です'); return true; }
  replace('#/' + nx.kind + '/' + nx.date + '/' + nx.n);
  return true;
}
function keys() {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.key === 'Escape') {
      if (document.querySelector('.sheet-wrap')) { closeSheet(); e.preventDefault(); return; }
      if (hasLayer()) { const x = currentLayer().querySelector('.xbtn'); if (x) { x.click(); e.preventDefault(); } }
      return;
    }
    if (document.querySelector('.sheet-wrap')) return;
    if (e.key === ' ' && currentKey()) { e.preventDefault(); togglePlay(); return; }
    if (e.key === 'ArrowRight' || e.key === 'j') { if (stepArticle(1)) e.preventDefault(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'k') { if (stepArticle(-1)) e.preventDefault(); return; }
    if (e.key === '/') { e.preventDefault(); presetSearch('all'); go('#/search'); return; }
    const n = '12345'.indexOf(e.key);
    if (n >= 0 && !hasLayer()) { replace('#/' + MODES[n]); window.scrollTo(0, 0); }
  });
}
// 記事の上で左右にはらうと、同じ日の次・前の記事へ(端からのはらいは iPhone の「戻る」に任せる)
function swipes() {
  let sx = 0, sy = 0, st = 0, on = false;
  const layers = document.getElementById('layers');
  layers.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !app.article) { on = false; return; }
    const t = e.touches[0];
    on = t.clientX > 28 && t.clientX < window.innerWidth - 28;
    sx = t.clientX; sy = t.clientY; st = Date.now();
  }, { passive: true });
  layers.addEventListener('touchend', (e) => {
    if (!on) return;
    on = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st > 600 || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.5) return;
    if (window.getSelection && String(window.getSelection())) return;
    stepArticle(dx < 0 ? 1 : -1);
  }, { passive: true });
}
