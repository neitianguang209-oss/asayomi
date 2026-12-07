// 今日: アプリを開いて最初に出る画面。押すのは大きな ▶ ひとつで、今日の分(ニュース → 雑学 → マナー → 学問)を
// まだの記事から続けて聞ける。下には今日の全記事を1列に並べ、読んだ・途中まで聞いた・いま流れているがひと目でわかる。
import { h, clear, jDate, todayJST, mdDate, stripMarkup } from './util.js';
import * as store from './store.js';
import { icon } from './art.js';
import { go } from './nav.js';
import { toast } from './ui.js';
import { todayFlow, listenToday, prepareToday, onListen, currentKey, resumeBanner, posOf, isPlaying, toggle } from './listen.js';

const ORDER = ['news', 'trivia', 'manner', 'study'];
const NAME = { news: 'ニュース', trivia: '雑学', manner: 'マナー', study: '学問' };
const keyOf = (it) => it.kind + ':' + it.date + ':' + it.n;
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');

function greeting() {
  const hr = new Date(Date.now() + 9 * 3600 * 1000).getUTCHours();
  return hr < 4 ? 'こんばんは' : hr < 11 ? 'おはようございます' : hr < 17 ? 'こんにちは' : 'こんばんは';
}
// 今日の分として出す日: 種類ごとの最新(届いていない種類は前の日のまま)
const dayOf = (k) => store.latest(k);

export function renderHome(root) {
  clear(root);
  root.className = 'hm';
  const wrap = h('div', { class: 'wrap' });
  root.append(wrap);
  const today = todayJST();
  const newest = ORDER.map(dayOf).filter(Boolean).sort().pop();
  if (!newest) {
    wrap.append(h('div', { class: 'boot' }, h('b', null, 'まだ何も届いていません'), '毎朝6時ごろ、ニュース・雑学・マナー・学問が5本ずつ届きます。'));
    return;
  }
  wrap.append(h('header', { class: 'hm-h' }, h('small', null, jDate(today)), h('h1', null, greeting())));

  // まだ今日の分が届いていない
  if (newest < today) {
    const jst = new Date(Date.now() + 9 * 3600 * 1000);
    const early = jst.getUTCHours() * 60 + jst.getUTCMinutes() < 6 * 60 + 30;
    const btn = h('button', { type: 'button' }, '確かめる');
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = '確認中…';
      const changed = await store.pull();
      if (!changed) { toast(store.S.status === 'idle' ? 'まだ届いていません' : '通信できませんでした'); btn.disabled = false; btn.textContent = '確かめる'; }
    });
    wrap.append(h('div', { class: 'notice' }, h('span', null, (early ? '今日の分は朝6時ごろ届きます。' : '今日の分はまだ届いていません。') + 'それまで ' + mdDate(newest) + ' の分を出しています。'), btn));
  }

  // 前の日の聞きかけ(今日の流れに入っている記事なら、下の大きなボタンが続きから流すので出さない)
  const inToday = (k) => todayFlow().all.some((e) => e.key === k);
  wrap.append(resumeBanner(inToday));

  /* ---- 大きなボタン ---- */
  const label = h('b');
  const sub = h('small');
  const bar = h('i');
  const pp = h('span', { class: 'hm-pp' });
  const hero = h('button', { class: 'hm-hero', type: 'button' },
    h('span', { class: 'hm-ht' }, h('em', null, '今日の分をまとめて聞く'), label, sub, h('span', { class: 'hm-bar' }, bar)), pp);
  hero.addEventListener('click', () => {
    const f = todayFlow();
    if (f.mine && currentKey()) { toggle(); return; } // 流している最中は、止める・続ける
    listenToday();
  });
  wrap.append(hero);

  /* ---- 種類ごとの進み具合 ---- */
  const kinds = h('div', { class: 'hm-k' });
  wrap.append(kinds);

  /* ---- 今日の記事を1列に ---- */
  const list = h('div', { class: 'hm-list' });
  wrap.append(list);

  /* ---- その先 ---- */
  const more = h('div', { class: 'hm-more' });
  wrap.append(more);

  let drawn = '';
  const paint = () => {
    const f = todayFlow();
    const items = ORDER.flatMap((k) => (dayOf(k) ? store.itemsOf(k, dayOf(k)) : []));
    const read = items.filter(store.isRead).length;
    const playingMine = f.mine && isPlaying();
    // 大きなボタン
    if (!f.left.length) label.textContent = '✓ 今日の' + items.length + '本はぜんぶ聞きました';
    else if (f.left.length < f.all.length) label.textContent = '続きから(' + NAME[f.left[0].kind] + ' ' + f.left[0].n + '本目〜・あと' + f.left.length + '本)';
    else label.textContent = f.all.length + '本を聞く';
    let t = f.mins ? '約' + f.mins + '分・画面を消しても流れます' : '画面を消しても流れます';
    if (f.mine && f.ready < f.total) t = f.progress || '声の用意 ' + f.ready + '/' + f.total + '本(押すとすぐ流れはじめます)';
    if (f.mine && f.error) t = f.error;
    if (f.needKey) t = 'はじめに Gemini のキーを1回だけ登録します';
    if (!f.left.length) t = 'もう一度聞くなら押してください';
    sub.textContent = t;
    bar.style.width = (items.length ? Math.round(read / items.length * 100) : 0) + '%';
    pp.replaceChildren(icon(playingMine ? 'pause' : 'play', 30));
    hero.setAttribute('aria-label', playingMine ? '止める' : label.textContent);
    hero.classList.toggle('done', !f.left.length);

    // 一覧は中身が変わったときだけ描き直す(声の用意のたびにちらつかないように)
    const sig = [currentKey(), items.map((it) => keyOf(it) + (store.isRead(it) ? 'r' : '') + (posOf(it) > 3 ? 'p' + Math.round(posOf(it) / 10) : '')).join()].join('|');
    if (sig === drawn) return;
    drawn = sig;

    clear(kinds);
    for (const k of ORDER) {
      const d = dayOf(k);
      if (!d) continue;
      const its = store.itemsOf(k, d);
      const n = its.filter(store.isRead).length;
      kinds.append(h('button', { type: 'button', class: 'k-' + k + (n >= its.length ? ' ok' : ''), onclick: () => { go('#/' + k); } },
        h('b', null, NAME[k]), h('small', null, n >= its.length ? '✓ ' + its.length + '本' : n + '/' + its.length)));
    }

    clear(list);
    const now = currentKey();
    for (const k of ORDER) {
      const d = dayOf(k);
      if (!d) continue;
      const its = store.itemsOf(k, d);
      list.append(h('div', { class: 'hm-sh k-' + k }, h('i'), NAME[k], d !== today ? h('small', null, mdDate(d) + 'の分') : null));
      for (const it of its) {
        const key = keyOf(it);
        const done = store.isRead(it);
        const at = posOf(it);
        const st = key === now ? h('span', { class: 'hm-now' }, isPlaying() ? '再生中' : '一時停止')
          : at > 3 ? h('span', { class: 'hm-pos' }, '▶ ' + fmt(at)) : done ? h('span', { class: 'hm-ok' }, icon('check', 14)) : null;
        list.append(h('div', { class: 'hm-r' + (done ? ' read' : '') + (key === now ? ' now' : '') },
          h('button', { class: 'hm-rt', type: 'button', onclick: () => go('#/' + it.kind + '/' + it.date + '/' + it.n) },
            h('span', { class: 'hm-n' }, String(it.n)),
            h('span', { class: 'hm-tx' }, h('b', null, stripMarkup(it.data.title || '')), st)),
          h('button', { class: 'hm-p', type: 'button', 'aria-label': 'ここから聞く', onclick: () => listenToday(key) }, icon('play', 16))));
      }
    }

    clear(more);
    const older = ORDER.flatMap((k) => store.unreadRecent(k)).filter((it) => it.date !== dayOf(it.kind)).length;
    if (older) {
      more.append(h('button', { class: 'hm-mb', type: 'button', onclick: () => go('#/unread') },
        h('b', null, '前の日の未読 ' + older + '本'), h('small', null, '見る・続けて聞く・まとめて既読に ›')));
    }
    more.append(h('button', { class: 'hm-mb', type: 'button', onclick: () => go('#/review') },
      h('b', null, '振り返り'), h('small', null, '雑学・マナー・学問・用語から5問 ›')));
  };
  paint();
  prepareToday();
  const off = onListen(() => { if (!root.isConnected || root.className !== 'hm') { off(); return; } paint(); });
  const onState = () => { if (!root.isConnected || root.className !== 'hm') { store.off('state', onState); return; } paint(); };
  store.on('state', onState);
}
