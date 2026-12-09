// 記事の下のボタン: 思考メモに送る・保存・ToDoに入れる・復習に入れる。(用語のシートは lookup.js)
import { h, stableUuid, todayJST, mdDate, stripMarkup } from './util.js';
import { APP_URL, MEMO_TAG, MEMO_TAGS } from './config.js';
import * as store from './store.js';
import { icon } from './art.js';
import { openSheet, toast } from './ui.js';

export function linkOf(it) {
  return APP_URL + '#/' + it.kind + '/' + it.date + '/' + it.n;
}

/* ---------- 思考メモ ----------
   思考メモ本体と同じ入口(shikou_memo_sync)を通す。要約だけを送るときのIDは記事ごとに固定なので、2回送っても増えない。
   opt.source: 思考メモの「どこから」({ kind: 'asayomi', sub: 'ニュース', name: 題, url })。opt.tagIds: タグ */
const NAME = { news: 'ニュース', trivia: '雑学', manner: 'マナー', study: '学問' };
export function sourceOfItem(it) {
  return { kind: 'asayomi', app: 'asayomi', sub: NAME[it.kind] || '', name: stripMarkup(it.data.title || ''), url: linkOf(it) };
}
function newUuid() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* 古い端末 */ }
  return stableUuid('r-' + Date.now() + '-' + Math.random());
}
export async function sendMemo(seed, body, opt) {
  const o = opt || {};
  const now = new Date().toISOString();
  const id = seed ? stableUuid(seed) : newUuid();
  const data = { id, body, tagIds: o.tagIds && o.tagIds.length ? o.tagIds : [MEMO_TAG], dateKey: todayJST(), createdAt: now, updatedAt: now };
  if (o.source) data.source = o.source;
  const res = await store.rpcPass('shikou_memo_sync', {
    p_changes: [{
      id, kind: 'note', deleted: false, updatedAt: now,
      data,
    }],
    p_since: null,
    p_device: 'asayomi',
  });
  if (!res || !(res.applied >= 1)) throw new Error('unconfirmed');
}
export function memoOf(it) {
  const d = it.data;
  if (it.kind === 'trivia') {
    // 以前のページから送った分と同じIDになるよう、種は「日付＋(番号-1)」
    const line = d.legacy ? d.title : d.gist || d.title;
    return { seed: 'trivia-' + it.date + '-' + (it.n - 1), body: line + '\n\n詳しく：' + linkOf(it) };
  }
  if (it.kind === 'manner' || it.kind === 'study') return { seed: it.kind + '-' + it.date + '-' + it.n, body: (d.gist || d.title) + '\n\n詳しく：' + linkOf(it) };
  const line = d.gist || (d.title + '\n' + store.briefOf(it));
  return { seed: 'news-' + it.date + '-' + it.n, body: line + '\n\n詳しく：' + linkOf(it) };
}
/* ---------- 思考メモに書くシート ----------
   記事の下・再生バー・言葉のシート・選んだ文から開く。ひとこと(空でもよい)と、気になった言葉や文(引用)、
   要約とリンクを添えて、思考メモへそのまま入れる(思考メモのアプリを開かなくてよい)。
   o.it: 記事(無ければ用語だけ) / o.quote: 気になった言葉・文 / o.quoteLabel: 引用の見出し / o.note: 添える説明(用語の意味など)
   o.seed: 何も書かずに送るときの固定ID(同じものを2回送っても増えない) / o.source: 記事が無いときの「どこから」 / o.onSent */
export function openMemoSheet(o) {
  const it = o.it || null;
  const tags = new Set([MEMO_TAG]);
  openSheet((sheet, close) => {
    const src = it ? sourceOfItem(it) : o.source;
    const where = src ? 'あさよみ ' + (src.sub ? src.sub + '・' : '') + (src.name || '') : 'あさよみ';
    const ta = h('textarea', { rows: '3', 'aria-label': '思ったこと', placeholder: 'ひとこと(思ったこと・あとで調べたいこと)。空のままでも送れます' });
    const quote = o.quote ? stripMarkup(String(o.quote)).trim() : '';
    let withSum = !!it;
    const sumBox = it ? h('label', { class: 'mm-sum' }) : null;
    const paintSum = () => {
      if (!sumBox) return;
      const cb = h('input', { type: 'checkbox' });
      cb.checked = withSum;
      cb.addEventListener('change', () => { withSum = cb.checked; });
      sumBox.replaceChildren(cb, h('span', null, '記事の要約とリンクも添える'));
    };
    paintSum();
    const chips = MEMO_TAGS.map((t) => {
      const c = h('button', { class: 'chip' + (tags.has(t.id) ? ' on' : ''), type: 'button', 'aria-pressed': String(tags.has(t.id)) }, '#' + t.name);
      c.addEventListener('click', () => {
        if (tags.has(t.id)) tags.delete(t.id); else tags.add(t.id);
        c.classList.toggle('on', tags.has(t.id));
        c.setAttribute('aria-pressed', String(tags.has(t.id)));
      });
      return c;
    });
    const stt = h('p', { class: 'status', role: 'status' });
    const btn = h('button', { class: 'bigbtn', type: 'button' }, '思考メモに入れる');
    btn.addEventListener('click', async () => {
      const own = ta.value.trim();
      const parts = [];
      if (own) parts.push(own);
      if (quote) parts.push((o.quoteLabel ? o.quoteLabel + '：' : '') + '「' + quote + '」' + (o.note ? '\n' + o.note : ''));
      else if (o.note) parts.push(o.note);
      if (it && withSum) parts.push(memoOf(it).body);
      else if (it) parts.push('詳しく：' + linkOf(it));
      if (!parts.length) { ta.focus(); return; }
      // ひとことも引用もなく要約だけなら、いつもの固定ID(2回送っても増えない)
      const seed = !own && !quote ? (it ? memoOf(it).seed : o.seed) : null;
      btn.disabled = true; btn.textContent = '送信中…'; stt.className = 'status'; stt.textContent = '';
      try {
        await sendMemo(seed, parts.join('\n\n'), { tagIds: [...tags], source: src });
        if (it && !own && !quote) store.st.set(store.sentId(it), { at: new Date().toISOString() });
        close();
        toast('思考メモに入れました（どこから：' + where.slice(0, 24) + '）');
        if (o.onSent) o.onSent();
      } catch (e) {
        btn.disabled = false; btn.textContent = '思考メモに入れる';
        stt.className = 'status err';
        stt.textContent = sendError(e);
      }
    });
    const q = quote ? h('blockquote', { class: 'mm-q' }) : null;
    if (q) { if (o.quoteLabel) q.append(h('small', null, o.quoteLabel)); q.append(quote); }
    sheet.append(...[
      h('h3', null, '思考メモに書く'),
      h('p', { class: 'mm-src' }, h('span', null, 'どこから'), where),
      q, ta, sumBox,
      h('div', { class: 'pre mm-tags' }, chips),
      btn, stt].filter(Boolean));
    // 引用があるときは、すぐ打てるように
    setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch (e) { /* そのまま */ } }, 60);
  });
}

export function sendError(e) {
  if (navigator.onLine === false) return '圏外のようです。つながってからもう一度どうぞ。';
  if (e && e.message === 'nokey') return '合言葉を入れると送れます。もう一度押してください。';
  if (e && e.message === 'unconfirmed') return '保存を確認できませんでした。思考メモで届いているか確かめてください。';
  return '送れませんでした。少し待ってもう一度どうぞ。';
}

/* ---------- ToDo(Google ToDo の「To Doリスト」へ) ---------- */
function openTodoSheet(it, onDone) {
  const d = it.data;
  const isTry = it.kind === 'news' && d.cat === 'ai' && /技術|トレンド|テクノロジー/.test(d.role || '');
  let prefix = isTry ? '試す' : '調べる';
  const subject = d.keyword || String(d.title || '').split(/[\u3000 ]/)[0] || d.title;
  openSheet((sheet, close) => {
    const ta = h('textarea', { rows: '3', 'aria-label': 'ToDoの内容' });
    ta.value = prefix + '：' + subject;
    const chips = ['調べる', '試す', '読む', '話す'].map((p) => {
      const c = h('button', { class: 'chip' + (p === prefix ? ' on' : ''), type: 'button' }, p);
      c.addEventListener('click', () => {
        ta.value = ta.value.replace(/^(調べる|試す|読む|話す)：/, '');
        ta.value = p + '：' + ta.value;
        prefix = p;
        chips.forEach((x) => x.classList.toggle('on', x === c));
      });
      return c;
    });
    const stt = h('p', { class: 'status', role: 'status' });
    const btn = h('button', { class: 'bigbtn', type: 'button' }, 'ToDoに入れる');
    btn.addEventListener('click', async () => {
      const title = ta.value.trim().replace(/\s+/g, ' ');
      if (!title) { ta.focus(); return; }
      btn.disabled = true; btn.textContent = '追加中…'; stt.className = 'status'; stt.textContent = '';
      try {
        const res = await store.rpcPass('asayomi_todo_add', { p_title: title, p_notes: d.title + '\n' + linkOf(it) });
        if (res && res.ok) {
          store.st.set(store.todoId(it), { at: new Date().toISOString(), title });
          close();
          toast(res.dup ? 'さっき入れたものと同じです' : 'ToDoに入れました（数分でGoogle ToDoに出ます）');
          if (onDone) onDone();
          return;
        }
        stt.className = 'status err';
        stt.textContent = res && res.reason === 'limit' ? '今日はたくさん入れたので、続きは明日にしましょう。' : '入れられませんでした。';
      } catch (e) {
        stt.className = 'status err';
        stt.textContent = navigator.onLine === false ? '圏外のようです。つながってからもう一度どうぞ。' : '入れられませんでした。少し待ってもう一度どうぞ。';
      }
      btn.disabled = false; btn.textContent = 'ToDoに入れる';
    });
    sheet.append(
      h('h3', null, 'ToDoに入れる'),
      h('p', { class: 'sd' }, 'Google ToDo の「To Doリスト」に入ります。メモ欄にこの記事へのリンクが付きます。'),
      h('div', { class: 'pre' }, chips), ta, btn, stt);
  });
}

/* ---------- 記事の上のバーの保存(しおり)ボタン ---------- */
export function saveToggle(it) {
  const b = h('button', { class: 'absave', type: 'button' });
  const paint = () => {
    const on = store.isSaved(it);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? '保存をやめる' : '保存する');
    b.title = on ? '保存済み(押すとやめる)' : 'あとで読み返すために保存';
    b.replaceChildren(icon('save', 18));
  };
  paint();
  b.addEventListener('click', () => {
    const on = store.toggleSave(it);
    paint();
    document.querySelectorAll('.actions .ghost[aria-pressed]').forEach((x) => { x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); x.replaceChildren(icon('save', 17), on ? '保存済み' : '保存'); });
    toast(on ? '保存しました（さがす → 保存 で見られます）' : '保存をやめました');
  });
  return b;
}

/* ---------- 記事の下のボタン一式 ---------- */
export function actionBar(it) {
  const box = h('div', { class: 'actions' });
  const send = h('button', { class: 'send', type: 'button' });
  const stt = h('p', { class: 'status', role: 'status' });
  const paintSend = () => {
    // 一度送っても、別のひとことを足して何度でも書ける
    if (store.st.has(store.sentId(it))) {
      send.className = 'send done'; send.disabled = false; send.textContent = '✓ 思考メモに送り済み・もう一度書く';
    } else {
      send.className = 'send'; send.disabled = false; send.textContent = '思考メモに書く';
    }
  };
  paintSend();
  send.addEventListener('click', () => openMemoSheet({ it, onSent: paintSend }));

  const save = h('button', { class: 'ghost', type: 'button' });
  const paintSave = () => {
    const on = store.isSaved(it);
    save.className = 'ghost' + (on ? ' on' : '');
    save.replaceChildren(icon('save', 17), on ? '保存済み' : '保存');
    save.setAttribute('aria-pressed', String(on));
  };
  paintSave();
  save.addEventListener('click', () => { const on = store.toggleSave(it); paintSave(); toast(on ? '保存しました（さがす → 保存 で見られます）' : '保存をやめました'); });

  const todo = h('button', { class: 'ghost', type: 'button' });
  const paintTodo = () => {
    const on = store.st.has(store.todoId(it));
    todo.className = 'ghost' + (on ? ' on b' : '');
    todo.replaceChildren(icon('todo', 17), on ? 'ToDo済み' : 'ToDoへ');
  };
  paintTodo();
  todo.addEventListener('click', () => openTodoSheet(it, paintTodo));

  const row = h('div', { class: 'act2' }, save, todo);
  if (it.kind !== 'news') {
    const cid = store.cardIdOf(it);
    const rev = h('button', { class: 'ghost', type: 'button' });
    const paintRev = () => {
      const c = store.st.get(cid);
      rev.className = 'ghost' + (c ? ' on g' : '');
      rev.replaceChildren(icon('cards', 17), c ? '復習 ' + mdDate(c.due) : '復習へ');
      rev.title = c ? '次の復習は ' + mdDate(c.due) + '。押すと外します' : '復習に入れる';
    };
    paintRev();
    rev.addEventListener('click', () => {
      if (store.st.has(cid)) { store.removeCard(cid); toast('復習から外しました'); }
      else { store.addCard(cid); toast('復習に入れました（あした出ます）'); }
      paintRev();
    });
    row.append(rev);
  } else {
    row.style.gridTemplateColumns = '1fr 1fr';
  }
  box.append(send, row, stt);
  box._it = it; // 本文の文を選んだときの「思考メモへ」が、どの記事かを知るため
  return box;
}


/* ---------- 本文の文を選んだら「思考メモへ」 ----------
   記事の本文を指やマウスでなぞって選ぶと、画面の下に「選んだ所を思考メモへ」が出る。 */
let selBtn = null;
let selTimer = 0;
function selectedInArticle() {
  const sel = window.getSelection && window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (text.length < 2 || text.length > 400) return null;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const el = node.nodeType === 1 ? node : node.parentElement;
  const layer = el && el.closest('.layer');
  if (!layer || el.closest('button, a, textarea, input, .sheet')) return null;
  const bar = layer.querySelector('.actions');
  return bar && bar._it ? { text, it: bar._it } : null;
}
function paintSelBtn() {
  const hit = selectedInArticle();
  if (!hit) { if (selBtn) selBtn.hidden = true; return; }
  if (!selBtn) {
    selBtn = h('button', { class: 'selmemo', type: 'button' }, icon('memo', 17), '選んだ所を思考メモへ');
    // 押したときに選択が外れても、その前に読んだ中身で開く
    selBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    selBtn.addEventListener('click', () => {
      const cur = selBtn._hit;
      selBtn.hidden = true;
      if (!cur) return;
      try { window.getSelection().removeAllRanges(); } catch (e) { /* そのまま */ }
      openMemoSheet({ it: cur.it, quote: cur.text, quoteLabel: '気になった所' });
    });
    document.body.append(selBtn);
  }
  selBtn._hit = hit;
  selBtn.hidden = false;
}
document.addEventListener('selectionchange', () => { clearTimeout(selTimer); selTimer = setTimeout(paintSelBtn, 250); });
