/* ============================================================
 * 刷题小屋 · 界面与交互
 * ============================================================ */
(function () {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const $$ = function (s) { return Array.from(document.querySelectorAll(s)); };
  const STORE_KEY = 'shuati.app.v1';
  const MODE_TITLE = { seq: '顺序练习', random: '随机练习', wrong: '易错题', recite: '背题模式' };

  let S = { v: 1, banks: [], activeId: '', seeded: false };
  let session = null;
  let pendingImport = null;
  let warnOnce = false;
  let pdfjsPromise = null;
  let pdfjsRoot = '';
  let tesseractPromise = null;

  /* ---------------- 小工具 ---------------- */

  function uid() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function truncate(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function toast(msg, ms) {
    const node = $('#toast');
    node.textContent = msg;
    node.classList.add('show');
    clearTimeout(node._timer);
    node._timer = setTimeout(function () { node.classList.remove('show'); }, ms || 2200);
  }

  function activeBank() {
    return S.banks.find(function (b) { return b.id === S.activeId; }) || S.banks[0] || null;
  }

  function typeLabel(q) {
    if (q.judge) return '判断';
    if (q.type === 'multi') return '多选';
    if (q.type === 'single') return '单选';
    return '简答';
  }

  function wrongCountOf(b) {
    if (!b) return 0;
    const set = new Set(b.questions.map(function (q) { return q.id; }));
    return (b.wrongIds || []).filter(function (id) { return set.has(id); }).length;
  }

  function makeBank(name, questions) {
    return {
      id: uid(), name: name || '我的题库', createdAt: Date.now(),
      questions: questions || [], wrongIds: [], stats: {}, seqIndex: 0, reciteIndex: 0
    };
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(S));
    } catch (e) {
      if (!warnOnce) {
        warnOnce = true;
        toast('本地存储不可用或空间已满，进度可能无法保存', 3000);
      }
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && Array.isArray(d.banks)) {
        S = { v: 1, banks: d.banks, activeId: d.activeId || '', seeded: !!d.seeded };
      }
    } catch (e) { /* 忽略损坏数据 */ }
  }

  /* ---------------- 首页 ---------------- */

  function renderHome() {
    showScreen('home');
    session = null;
    const b = activeBank();
    const total = b ? b.questions.length : 0;
    const wc = wrongCountOf(b);
    $('#bankName').textContent = b ? b.name : '还没有题库';
    $('#bankMeta').textContent = b ? ('共 ' + total + ' 题 · ' + wc + ' 道易错') : '点击下方导入题目文件开始';
    $('#statTotal').textContent = total;
    $('#statDone').textContent = b ? Object.keys(b.stats || {}).length : 0;
    $('#statWrong').textContent = wc;
    const seqIdx = b ? Math.min(b.seqIndex || 0, Math.max(0, total - 1)) : 0;
    $('#seqSub').textContent = total ? ((b.seqIndex || 0) > 0 ? '继续第 ' + (seqIdx + 1) + ' 题' : '按题号逐个练') : '题库是空的';
    const reciteIdx = b ? Math.min(b.reciteIndex || 0, Math.max(0, total - 1)) : 0;
    $('#reciteSub').textContent = total ? ((b.reciteIndex || 0) > 0 ? '继续背第 ' + (reciteIdx + 1) + ' 题' : '答案直接看，快速背一遍') : '题库是空的';
    $('#wrongSub').textContent = total ? (wc ? wc + ' 道待攻克' : '暂时没有错题') : '暂无错题';
    $('#btnSeq').classList.toggle('dim', !total);
    $('#btnRandom').classList.toggle('dim', !total);
    $('#btnWrong').classList.toggle('dim', !total || !wc);
    $('#btnRecite').classList.toggle('dim', !total);
  }

  function showScreen(name) {
    $('#screenHome').classList.toggle('hidden', name !== 'home');
    $('#screenPractice').classList.toggle('hidden', name !== 'practice');
    if (name === 'home') window.scrollTo(0, 0);
  }

  /* ---------------- 练习 ---------------- */

  function startPractice(mode) {
    const b = activeBank();
    if (!b || !b.questions.length) { toast('题库是空的，先导入题目吧'); return; }
    let ids = b.questions.map(function (q) { return q.id; });
    let idx = 0;
    if (mode === 'seq') {
      if ((b.seqIndex || 0) >= ids.length) { b.seqIndex = 0; save(); }
      idx = b.seqIndex || 0;
    } else if (mode === 'recite') {
      if ((b.reciteIndex || 0) >= ids.length) { b.reciteIndex = 0; save(); }
      idx = b.reciteIndex || 0;
    } else if (mode === 'random') {
      ids = shuffle(ids.slice());
    } else if (mode === 'wrong') {
      const valid = new Set(ids);
      const list = [];
      (b.wrongIds || []).forEach(function (id) {
        if (valid.has(id) && list.indexOf(id) < 0) list.push(id);
      });
      if (!list.length) { toast('易错题是空的，先去练几题吧'); return; }
      ids = list;
    }
    session = { mode: mode, bankId: b.id, ids: ids, idx: idx, results: Object.create(null), pending: [], revealed: false, draft: Object.create(null), finished: false };
    showScreen('practice');
    window.scrollTo(0, 0);
    renderPractice();
  }

  function getQuestion(id) {
    const b = activeBank();
    if (!b) return null;
    return b.questions.find(function (q) { return q.id === id; }) || null;
  }

  function currentQ() {
    if (!session) return null;
    return getQuestion(session.ids[session.idx]);
  }

  function judgeText(q) {
    const o = (q.options || []).find(function (x) { return x.k === q.answer; });
    if (o) return o.t;
    return q.answer === 'A' ? '正确' : '错误';
  }

  function answerBrief(q) {
    if (q.judge) return judgeText(q);
    if (!q.options || !q.options.length) return '';
    return q.answer.split('').join('、');
  }

  function appendExplain(card, text) {
    const box = el('div', 'explain');
    box.appendChild(el('div', 'explain-label', '解析'));
    const t = el('div', 'explain-text', text);
    box.appendChild(t);
    card.appendChild(box);
  }

  function appendBanner(card, q, res) {
    const row = el('div', 'banner ' + (res.correct ? 'good' : 'bad'));
    if (res.correct) {
      row.textContent = q.type === 'text' ? '✅ 已记为掌握' : (session.mode === 'wrong' ? '✅ 回答正确，已移出易错题' : '✅ 回答正确');
    } else {
      row.textContent = q.type === 'text' ? '❌ 已记入易错题' : ('❌ 回答错误 · 正确答案：' + answerBrief(q));
    }
    card.appendChild(row);
  }

  function appendWrongToggle(card, q) {
    const b = activeBank();
    if (!b) return;
    const inW = b.wrongIds.indexOf(q.id) >= 0;
    const row = el('div', 'wrong-row');
    const btn = el('button', 'linkbtn', inW ? '★ 移出易错题' : '☆ 加入易错题');
    btn.onclick = function () {
      if (inW) {
        const i = b.wrongIds.indexOf(q.id);
        if (i >= 0) b.wrongIds.splice(i, 1);
        toast('已移出易错题');
      } else {
        b.wrongIds.push(q.id);
        toast('已加入易错题');
      }
      save();
      renderPractice();
    };
    row.appendChild(btn);
    card.appendChild(row);
  }

  function renderPractice() {
    const b = activeBank();
    if (!session || !b) { renderHome(); return; }
    if (session.finished) { renderFinish(); return; }
    const q = currentQ();
    if (!q) { session.finished = true; renderFinish(); return; }

    $('#pracTitle').textContent = MODE_TITLE[session.mode];
    $('#pracPos').textContent = (session.idx + 1) + ' / ' + session.ids.length;
    $('#progBar').style.width = ((session.idx + 1) / session.ids.length * 100) + '%';

    if (session.mode === 'recite') { renderRecitePractice(q); return; }
    const res = session.results[q.id];

    const body = $('#pracBody');
    body.innerHTML = '';
    const card = el('div', 'qcard');

    const meta = el('div', 'qmeta');
    const typeCls = q.judge ? 'b-judge' : (q.type === 'multi' ? 'b-multi' : (q.type === 'text' ? 'b-text' : 'b-single'));
    meta.appendChild(el('span', 'badge ' + typeCls, typeLabel(q)));
    meta.appendChild(el('span', 'qno', '第 ' + (session.idx + 1) + ' 题'));
    card.appendChild(meta);

    const stem = el('div', 'qstem', q.stem);
    card.appendChild(stem);

    if (q.type === 'text') {
      if (!res) {
        const ta = el('textarea', 'recall');
        ta.rows = 2;
        ta.placeholder = '可以先在这里写下你的答案（可选）';
        ta.value = session.draft[q.id] || '';
        ta.addEventListener('input', function () { session.draft[q.id] = ta.value; });
        card.appendChild(ta);
        if (!session.revealed) {
          const showBtn = el('button', 'btn soft block', '查看参考答案');
          showBtn.onclick = function () { session.revealed = true; renderPractice(); };
          card.appendChild(showBtn);
        }
      }
      if (res || session.revealed) {
        const ansBox = el('div', 'answer-box');
        ansBox.appendChild(el('div', 'answer-label', '参考答案'));
        ansBox.appendChild(el('div', 'answer-text', q.answer));
        card.appendChild(ansBox);
      }
      if (res) appendBanner(card, q, res);
      if (q.explanation) appendExplain(card, q.explanation);
      if (!res && session.revealed) {
        const selfRow = el('div', 'self-row');
        const ok = el('button', 'btn ok', '✅ 记对了');
        const no = el('button', 'btn bad', '❌ 没记住');
        ok.onclick = function () { finishAnswer(q, [], true); };
        no.onclick = function () { finishAnswer(q, [], false); };
        selfRow.appendChild(ok);
        selfRow.appendChild(no);
        card.appendChild(selfRow);
      }
      if (res) appendWrongToggle(card, q);
    } else {
      const wrap = el('div', 'opts');
      q.options.forEach(function (o) {
        const btn = el('button', 'opt');
        btn.appendChild(el('span', 'okey', q.judge ? (o.t === '正确' ? '✓' : '✗') : o.k));
        btn.appendChild(el('span', 'otext', o.t));
        if (res) {
          btn.classList.add('locked');
          if (o.k === q.answer) btn.classList.add('correct');
          else if (res.picked.indexOf(o.k) >= 0) btn.classList.add('wrong');
        } else if (q.type === 'multi' && session.pending.indexOf(o.k) >= 0) {
          btn.classList.add('selected');
        }
        btn.onclick = function () { onPickOption(q, o.k); };
        wrap.appendChild(btn);
      });
      card.appendChild(wrap);

      if (q.type === 'multi' && !res) {
        const sub = el('button', 'btn primary block', '提交答案');
        sub.disabled = !session.pending.length;
        sub.onclick = function () { submitMulti(q); };
        card.appendChild(sub);
      }
      if (res) {
        appendBanner(card, q, res);
        if (q.explanation) appendExplain(card, q.explanation);
        appendWrongToggle(card, q);
      }
    }

    if (res) {
      const act = el('div', 'q-actions');
      const redo = el('button', 'linkbtn', '↺ 重做本题');
      redo.onclick = function () {
        delete session.results[q.id];
        session.pending = [];
        session.revealed = false;
        renderPractice();
      };
      act.appendChild(redo);
      card.appendChild(act);
    }

    body.appendChild(card);
    renderBottom();
  }

  function answerFull(q) {
    if (q.judge) return judgeText(q);
    if (!q.options || !q.options.length) return q.answer;
    return q.answer.split('').map(function (k) {
      const o = q.options.find(function (x) { return x.k === k; });
      return o ? (k + '（' + o.t + '）') : k;
    }).join('  ');
  }

  function renderRecitePractice(q) {
    const body = $('#pracBody');
    body.innerHTML = '';
    const card = el('div', 'qcard');

    const meta = el('div', 'qmeta');
    const typeCls = q.judge ? 'b-judge' : (q.type === 'multi' ? 'b-multi' : (q.type === 'text' ? 'b-text' : 'b-single'));
    meta.appendChild(el('span', 'badge ' + typeCls, typeLabel(q)));
    meta.appendChild(el('span', 'qno', '第 ' + (session.idx + 1) + ' 题'));
    card.appendChild(meta);
    card.appendChild(el('div', 'qstem', q.stem));

    if (q.type === 'text') {
      const ansBox = el('div', 'answer-box');
      ansBox.appendChild(el('div', 'answer-label', '参考答案'));
      ansBox.appendChild(el('div', 'answer-text', q.answer));
      card.appendChild(ansBox);
    } else {
      const wrap = el('div', 'opts');
      q.options.forEach(function (o) {
        const item = el('div', 'opt');
        item.appendChild(el('span', 'okey', q.judge ? (o.t === '正确' ? '✓' : '✗') : o.k));
        item.appendChild(el('span', 'otext', o.t));
        if (q.answer.indexOf(o.k) >= 0) item.classList.add('correct');
        wrap.appendChild(item);
      });
      card.appendChild(wrap);
      card.appendChild(el('div', 'banner good', '正确答案：' + answerFull(q)));
    }

    if (q.explanation) appendExplain(card, q.explanation);
    appendWrongToggle(card, q);
    body.appendChild(card);
    renderBottom();
  }

  function renderBottom() {
    const bar = $('#pracBottom');
    bar.innerHTML = '';
    if (!session || session.finished) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    const row = el('div', 'btn-row');
    const prev = el('button', 'btn ghost', '上一题');
    prev.disabled = session.idx === 0;
    prev.onclick = function () { goto(session.idx - 1); };
    const last = session.idx === session.ids.length - 1;
    const next = el('button', 'btn primary grow', last ? (session.mode === 'recite' ? '背完本轮' : '完成本轮') : '下一题');
    next.onclick = function () { goto(session.idx + 1); };
    row.appendChild(prev);
    row.appendChild(next);
    bar.appendChild(row);
  }

  function onPickOption(q, key) {
    if (!session || session.results[q.id]) return;
    if (q.type === 'multi') {
      const i = session.pending.indexOf(key);
      if (i >= 0) session.pending.splice(i, 1);
      else session.pending.push(key);
      renderPractice();
      return;
    }
    finishAnswer(q, [key], key === q.answer);
  }

  function submitMulti(q) {
    if (!session || !session.pending.length || session.results[q.id]) return;
    const picked = session.pending.slice().sort();
    finishAnswer(q, picked, picked.join('') === q.answer);
  }

  function finishAnswer(q, picked, correct) {
    const b = activeBank();
    if (!b || !session) return;
    session.results[q.id] = { picked: picked.slice(), correct: !!correct };
    session.pending = [];
    session.revealed = false;
    const st = b.stats[q.id] || { right: 0, wrong: 0 };
    if (correct) st.right++; else st.wrong++;
    st.last = Date.now();
    b.stats[q.id] = st;
    if (!correct) {
      if (b.wrongIds.indexOf(q.id) < 0) b.wrongIds.push(q.id);
    } else if (session.mode === 'wrong') {
      const i = b.wrongIds.indexOf(q.id);
      if (i >= 0) b.wrongIds.splice(i, 1);
    }
    save();
    renderPractice();
    requestAnimationFrame(function () {
      const bn = document.querySelector('.banner');
      if (bn && bn.scrollIntoView) bn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function goto(i) {
    if (!session) return;
    if (i < 0) return;
    if (i >= session.ids.length) { finishSession(); return; }
    session.idx = i;
    session.pending = [];
    session.revealed = false;
    if (session.mode === 'seq') {
      const b = activeBank();
      if (b) { b.seqIndex = i; save(); }
    } else if (session.mode === 'recite') {
      const b = activeBank();
      if (b) { b.reciteIndex = i; save(); }
    }
    window.scrollTo(0, 0);
    renderPractice();
  }

  function finishSession() {
    if (!session) return;
    session.finished = true;
    if (session.mode === 'seq') {
      const b = activeBank();
      if (b) { b.seqIndex = 0; save(); }
    } else if (session.mode === 'recite') {
      const b = activeBank();
      if (b) { b.reciteIndex = 0; save(); }
    }
    renderFinish();
    window.scrollTo(0, 0);
  }

  function renderFinish() {
    const body = $('#pracBody');
    body.innerHTML = '';
    const b = activeBank();
    const total = session.ids.length;
    let answered = 0, right = 0;
    session.ids.forEach(function (id) {
      const r = session.results[id];
      if (r) { answered++; if (r.correct) right++; }
    });
    $('#pracTitle').textContent = MODE_TITLE[session.mode];
    $('#pracPos').textContent = '完成';
    $('#progBar').style.width = '100%';
    const bar = $('#pracBottom');
    bar.innerHTML = '';
    bar.classList.add('hidden');

    if (session.mode === 'recite') {
      const card = el('div', 'finish-card');
      card.appendChild(el('div', 'finish-emoji', '🧠'));
      card.appendChild(el('div', 'finish-title', '本轮背题完成'));
      const stats = el('div', 'finish-stats');
      stats.innerHTML =
        '<div><b>' + total + '</b><span>本轮背题</span></div>' +
        '<div><b>' + wrongCountOf(b) + '</b><span>当前易错</span></div>';
      card.appendChild(stats);
      card.appendChild(el('div', 'finish-note', '合上答案，再做几道题巩固一下吧'));
      const actions = el('div', 'finish-actions');
      const again = el('button', 'btn primary', '再背一遍');
      again.onclick = function () { restartPractice(); };
      const home = el('button', 'btn ghost', '返回首页');
      home.onclick = function () { session = null; renderHome(); };
      actions.appendChild(again);
      actions.appendChild(home);
      card.appendChild(actions);
      body.appendChild(card);
      return;
    }

    const card = el('div', 'finish-card');
    card.appendChild(el('div', 'finish-emoji', (answered > 0 && right === answered) ? '🎉' : '✅'));
    card.appendChild(el('div', 'finish-title', '本轮完成'));
    const stats = el('div', 'finish-stats');
    stats.innerHTML =
      '<div><b>' + answered + '</b><span>已答</span></div>' +
      '<div><b>' + right + '</b><span>答对</span></div>' +
      '<div><b>' + (answered - right) + '</b><span>答错</span></div>';
    card.appendChild(stats);

    let note;
    if (session.mode === 'wrong') {
      const left = wrongCountOf(b);
      note = left ? '还有 ' + left + ' 道易错题' : '易错题全部清空了，太棒了';
    } else if (answered < total) {
      note = '还有 ' + (total - answered) + ' 题没作答';
    } else {
      note = right === total ? '全部答对，太厉害了！' : '答对 ' + right + ' / ' + answered;
    }
    card.appendChild(el('div', 'finish-note', note));

    const actions = el('div', 'finish-actions');
    const again = el('button', 'btn primary', '再练一遍');
    again.onclick = function () { restartPractice(); };
    const home = el('button', 'btn ghost', '返回首页');
    home.onclick = function () { session = null; renderHome(); };
    actions.appendChild(again);
    actions.appendChild(home);
    card.appendChild(actions);
    body.appendChild(card);
  }

  function restartPractice() {
    if (!session) return;
    const mode = session.mode;
    const b = activeBank();
    if (mode === 'seq' && b) { b.seqIndex = 0; save(); }
    if (mode === 'recite' && b) { b.reciteIndex = 0; save(); }
    startPractice(mode);
  }

  function resetCurrentSession() {
    if (!session) return;
    if (!window.confirm(session.mode === 'recite' ? '重新开始本轮背题？' : '重新开始本轮练习？')) return;
    restartPractice();
  }

  /* ---------------- 弹层 ---------------- */

  function openMask(id) {
    const m = $('#' + id);
    if (!m) return;
    m.classList.remove('hidden');
    document.body.classList.add('no-scroll');
  }

  function closeMask(id) {
    const m = $('#' + id);
    if (!m) return;
    m.classList.add('hidden');
    if (!$$('.mask:not(.hidden)').length) document.body.classList.remove('no-scroll');
  }

  /* ---------------- 导入 ---------------- */

  function setImportTab(tab) {
    $$('#importTabs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === tab);
    });
    $('#importFilePane').classList.toggle('hidden', tab !== 'file');
    $('#importPastePane').classList.toggle('hidden', tab !== 'paste');
  }

  function openImport(tab) {
    pendingImport = null;
    setImportTab(tab);
    $('#importPreview').classList.add('hidden');
    $('#importMsg').textContent = '';
    $('#pvSummary').textContent = '';
    $('#pvList').innerHTML = '';
    $('#pvWarn').innerHTML = '';
    if (tab === 'paste') $('#pasteBox').value = '';
    openMask('importMask');
  }

  function dedupeList(qs) {
    const seen = new Set();
    const out = [];
    let duplicates = 0;
    qs.forEach(function (q) {
      if (seen.has(q.id)) { duplicates++; return; }
      seen.add(q.id);
      out.push(q);
    });
    return { questions: out, duplicates: duplicates };
  }

  async function handleFiles(files) {
    const msg = $('#importMsg');
    const pickBtn = $('#pickBtn');
    pickBtn.disabled = true;
    const all = [];
    const warns = [];
    let firstBase = '';
    try {
      for (const f of files) {
        msg.textContent = '正在识别：' + (f.name || '文件');
        await new Promise(function (r) { setTimeout(r, 15); });
        try {
          const r = await parseAnyFile(f);
          if (!firstBase) firstBase = String(f.name || '导入题库').replace(/\.[^.]+$/, '');
          all.push.apply(all, r.questions || []);
          (r.warnings || []).forEach(function (w) { warns.push(f.name + '：' + w); });
        } catch (err) {
          warns.push((f.name || '文件') + '：' + (err && err.message ? err.message : '解析失败'));
        }
      }
    } finally {
      pickBtn.disabled = false;
    }
    const ded = dedupeList(all);
    if (!ded.questions.length) {
      pendingImport = null;
      $('#importPreview').classList.add('hidden');
      msg.textContent = '没有识别到题目' + (warns.length ? '：' + warns.slice(0, 2).join('；') : '，请检查文件内容');
      return;
    }
    const src = files.length === 1 ? (firstBase || '导入题库') : ((firstBase || '导入题库') + '等' + files.length + '份');
    pendingImport = { questions: ded.questions, warnings: warns, sourceName: src };
    msg.textContent = '';
    showImportPreview();
  }

  function showImportPreview() {
    if (!pendingImport) return;
    const qs = pendingImport.questions;
    const counts = { single: 0, multi: 0, judge: 0, text: 0 };
    qs.forEach(function (q) {
      if (q.type === 'text') counts.text++;
      else if (q.judge) counts.judge++;
      else if (q.type === 'multi') counts.multi++;
      else counts.single++;
    });
    $('#pvSummary').textContent =
      '识别到 ' + qs.length + ' 道题：单选 ' + counts.single + ' · 多选 ' + counts.multi + ' · 判断 ' + counts.judge + ' · 简答 ' + counts.text;

    const list = $('#pvList');
    list.innerHTML = '';
    qs.slice(0, 4).forEach(function (q, i) {
      const item = el('div', 'pv-item');
      const top = el('div', 'pv-top');
      top.appendChild(el('span', 'pv-no', String(i + 1)));
      top.appendChild(el('span', 'pv-badge', typeLabel(q)));
      item.appendChild(top);
      item.appendChild(el('div', 'pv-stem', truncate(q.stem, 72)));
      const ansText = q.type === 'text' ? ('答案：' + truncate(q.answer, 46)) : ('答案：' + (q.judge ? judgeText(q) : q.answer));
      item.appendChild(el('div', 'pv-ans', ansText));
      list.appendChild(item);
    });
    if (qs.length > 4) list.appendChild(el('div', 'pv-more', '…… 还有 ' + (qs.length - 4) + ' 道'));

    const warnBox = $('#pvWarn');
    warnBox.innerHTML = '';
    const ws = (pendingImport.warnings || []).slice(0, 5);
    if (ws.length) {
      const box = el('div', 'warns');
      box.appendChild(el('div', 'warn-title', '有 ' + pendingImport.warnings.length + ' 条提示'));
      ws.forEach(function (w) { box.appendChild(el('div', 'warn-item', '· ' + w)); });
      warnBox.appendChild(box);
    }

    const b = activeBank();
    const appendRadio = $('#importMask input[name="dest"][value="append"]');
    const newRadio = $('#importMask input[name="dest"][value="new"]');
    appendRadio.disabled = !b || !b.questions.length;
    if (!appendRadio.disabled) appendRadio.checked = true;
    else newRadio.checked = true;
    $('#newBankName').value = pendingImport.sourceName || '新题库';
    updateDestUI();
    $('#importPreview').classList.remove('hidden');
  }

  function updateDestUI() {
    const dest = $('#importMask input[name="dest"]:checked');
    const val = dest ? dest.value : 'new';
    $('#newBankName').classList.toggle('hidden', val !== 'new');
    const btn = $('#confirmImport');
    if (pendingImport) {
      const n = pendingImport.questions.length;
      btn.disabled = val === 'append' && !activeBank();
      btn.textContent = val === 'new' ? ('新建题库并导入 ' + n + ' 题') : ('追加导入 ' + n + ' 题');
    }
  }

  function confirmImport() {
    if (!pendingImport || !pendingImport.questions.length) return;
    const dest = $('#importMask input[name="dest"]:checked');
    const val = dest ? dest.value : 'new';
    let bank;
    if (val === 'new' || !activeBank()) {
      const name = ($('#newBankName').value || '').trim() || '新题库';
      bank = makeBank(name, []);
      S.banks.push(bank);
      S.activeId = bank.id;
    } else {
      bank = activeBank();
    }
    let added = 0, dup = 0;
    const existing = new Set(bank.questions.map(function (q) { return q.id; }));
    pendingImport.questions.forEach(function (q) {
      if (existing.has(q.id)) { dup++; return; }
      bank.questions.push(q);
      existing.add(q.id);
      added++;
    });
    save();
    closeMask('importMask');
    pendingImport = null;
    renderHome();
    toast('已导入 ' + added + ' 道题' + (dup ? '，跳过重复 ' + dup + ' 道' : ''));
  }

  function parsePaste() {
    const text = ($('#pasteBox').value || '').trim();
    if (!text) { toast('先粘贴题目文字'); return; }
    const r = parseRawText(text);
    const ded = dedupeList(r.questions || []);
    const warnings = (r.warnings || []).slice();
    if (!ded.questions.length) {
      pendingImport = null;
      $('#importPreview').classList.add('hidden');
      $('#importMsg').textContent = '没有识别到题目' + (warnings.length ? '：' + warnings.slice(0, 2).join('；') : '。题目需要编号或空行分隔，并包含“答：/答案：”');
      return;
    }
    pendingImport = { questions: ded.questions, warnings: warnings, sourceName: '粘贴题目' };
    $('#importMsg').textContent = '';
    showImportPreview();
  }

  /* ---------------- 文件格式分发 ---------------- */

  function fileToBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      try {
        const fr = new FileReader();
        fr.onload = function () { resolve(fr.result); };
        fr.onerror = function () { reject(new Error('读取文件失败')); };
        fr.readAsArrayBuffer(file);
      } catch (e) { reject(e); }
    });
  }

  async function parseAnyFile(file) {
    const name = file.name || '';
    const ext = (name.indexOf('.') >= 0 ? name.split('.').pop() : '').toLowerCase();
    const mime = String(file.type || '').toLowerCase();
    const buf = await fileToBuffer(file);

    if (['txt', 'md', 'markdown', 'text', 'log'].indexOf(ext) >= 0) {
      return parseRawText(decodeTextBuffer(buf));
    }
    if (ext === 'json' || mime.indexOf('json') >= 0) {
      let obj;
      try { obj = JSON.parse(decodeTextBuffer(buf)); }
      catch (e) { throw new Error('JSON 格式错误'); }
      return jsonToQuestions(obj);
    }
    if (['csv', 'tsv'].indexOf(ext) >= 0 || mime.indexOf('csv') >= 0) {
      const text = decodeTextBuffer(buf);
      const delim = ext === 'tsv' ? '\t' : detectDelimiter(text);
      const r = rowsToQuestions(parseDelimited(text, delim));
      if (!r.questions.length) return parseRawText(text);
      return r;
    }
    if (ext === 'docx' || mime.indexOf('wordprocessingml') >= 0) return docxToQuestions(buf);
    if (ext === 'xlsx' || mime.indexOf('spreadsheetml') >= 0) return xlsxToQuestions(buf);
    if (ext === 'xls') throw new Error('不支持旧版 .xls，请另存为 .xlsx 或 .csv');
    if (ext === 'doc') throw new Error('不支持旧版 .doc，请另存为 .docx 或 .txt');
    if (ext === 'pdf' || mime.indexOf('pdf') >= 0) return parsePdfBuffer(buf);
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].indexOf(ext) >= 0 || mime.indexOf('image') === 0) return parseImageFile(file);
    if (['html', 'htm'].indexOf(ext) >= 0) return parseRawText(htmlToText(decodeTextBuffer(buf)));

    // 未知扩展名：按文件头猜测
    const u8 = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
    const head = Array.from(u8).map(function (b) { return String.fromCharCode(b); }).join('');
    if (head.indexOf('%PDF') >= 0) return parsePdfBuffer(buf);
    if (u8[0] === 0x50 && u8[1] === 0x4B) {
      try { return await docxToQuestions(buf); }
      catch (e) { try { return await xlsxToQuestions(buf); } catch (e2) { /* fallthrough */ } }
    }
    const text = decodeTextBuffer(buf);
    if (/\u0000/.test(text.slice(0, 4000))) throw new Error('暂不支持该文件格式');
    if (text.trim().toLowerCase().startsWith('<!doctype html') || text.trim().toLowerCase().startsWith('<html')) {
      return parseRawText(htmlToText(text));
    }
    return parseRawText(text);
  }

  /* ---------------- PDF ---------------- */

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('脚本加载失败')); };
      document.head.appendChild(s);
    });
  }

  async function loadPdfJs() {
    if (window.pdfjsLib) return window.pdfjsLib;
    if (pdfjsPromise) return pdfjsPromise;
    const bases = [
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/',
      'https://unpkg.com/pdfjs-dist@4.6.82/build/'
    ];
    pdfjsPromise = (async function () {
      for (const base of bases) {
        try {
          const mod = await import(/* pdf.js */ base + 'pdf.min.mjs');
          mod.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
          pdfjsRoot = base.replace(/build\/$/, '');
          window.pdfjsLib = mod;
          return mod;
        } catch (e) { /* try next */ }
      }
      throw new Error('PDF 组件加载失败，请联网后重试');
    })();
    try { return await pdfjsPromise; }
    catch (e) { pdfjsPromise = null; throw e; }
  }

  async function parsePdfBuffer(buf) {
    const msg = $('#importMsg');
    msg.textContent = '正在加载 PDF 解析组件…';
    const pdfjs = await loadPdfJs();
    msg.textContent = '正在提取 PDF 文字…';
    const root = pdfjsRoot || 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/';
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(buf),
      cMapUrl: root + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: root + 'standard_fonts/'
    }).promise;
    let text = '';
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items = (content.items || []).filter(function (it) { return it.str && String(it.str).trim(); });
      items.sort(function (a, b) {
        return (b.transform[5] - a.transform[5]) || (a.transform[4] - b.transform[4]);
      });
      const lines = [];
      let cur = null;
      items.forEach(function (it) {
        const y = it.transform[5];
        if (!cur || Math.abs(y - cur.y) > 3) {
          if (cur && cur.text.trim()) lines.push(cur.text);
          cur = { y: y, text: '' };
        }
        const s = String(it.str);
        let sep = '';
        if (cur.text) {
          if (/[A-Za-z0-9]$/.test(cur.text) && /^[A-Za-z0-9]/.test(s)) sep = ' ';
          else if (/^[A-Ha-h]\s*[.、．)）:：]/.test(s) || /^\d{1,4}\s*[.、．)）]/.test(s) ||
                   /^(?:参考)?(?:答案|答)\s*[:：]/.test(s) || /^[（(]\s*[A-H]\s*[)）]/.test(s) || /^【/.test(s)) sep = ' ';
        }
        cur.text += sep + s;
      });
      if (cur && cur.text.trim()) lines.push(cur.text);
      const pageLines = lines.filter(function (l) {
        const t = l.trim();
        if (!t) return false;
        if (t === String(p)) return false;
        if (/^第\s*\d+\s*页$/.test(t)) return false;
        if (/^-\s*\d+\s*-$/.test(t)) return false;
        return true;
      });
      text += pageLines.join('\n') + '\n';
    }
    // PDF 换行可能把括号内答案拆开，如 “（正\n确）”
    for (let k = 0; k < 2; k++) {
      text = text.replace(/([（(【\[])([^（）()【】\n]{0,6})\n([^（）()【】\n]{1,6})([）)】\]])/g, '$1$2$3$4');
    }
    if (!text.trim()) throw new Error('PDF 没有可提取的文字（扫描版请用图片识别或粘贴文字）');
    return parseRawText(text);
  }

  /* ---------------- 图片 OCR ---------------- */

  async function loadTesseract() {
    if (window.Tesseract) return window.Tesseract;
    if (tesseractPromise) return tesseractPromise;
    const urls = [
      'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
      'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js'
    ];
    tesseractPromise = (async function () {
      for (const u of urls) {
        try {
          await loadScript(u);
          if (window.Tesseract) return window.Tesseract;
        } catch (e) { /* try next */ }
      }
      throw new Error('图片识别组件加载失败，请联网后重试');
    })();
    try { return await tesseractPromise; }
    catch (e) { tesseractPromise = null; throw e; }
  }

  function loadImageEl(url) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('图片加载失败')); };
      img.src = url;
    });
  }

  async function prepareOcrImage(file) {
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImageEl(url);
      const minW = 1400;
      const scale = img.width < minW ? Math.min(2, minW / img.width) : 1;
      if (scale <= 1.05) { URL.revokeObjectURL(url); return file; }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
      URL.revokeObjectURL(url);
      return blob || file;
    } catch (e) { return file; }
  }

  async function parseImageFile(file) {
    const msg = $('#importMsg');
    msg.textContent = '正在下载文字识别模型（首次较慢）…';
    const T = await loadTesseract();
    msg.textContent = '正在识别图片中的文字…';
    const worker = await T.createWorker('chi_sim+eng', 1, {
      logger: function (m) {
        if (m && m.status) msg.textContent = '图片识别：' + m.status + ' ' + Math.round((m.progress || 0) * 100) + '%';
      }
    });
    try {
      try { await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' }); } catch (e) { /* 旧版本忽略 */ }
      const input = await prepareOcrImage(file);
      msg.textContent = '正在识别图片中的文字…';
      const result = await worker.recognize(input);
      let text = (result && result.data && result.data.text) || '';
      text = text.replace(/[ \t]+/g, ' ')
        .replace(/([\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])/g, '$1')
        .replace(/\s+([，。、；：？！）】》.,;:!?])/g, '$1')
        .replace(/([（【《(])\s+/g, '$1')
        .replace(/(\d)\s+([.、．])/g, '$1$2')
        .replace(/([A-Ha-h])\s+([.、．)）:：])/g, '$1$2');
      if (!text.trim()) throw new Error('图片中没有识别到文字');
      return parseRawText(text);
    } finally {
      try { await worker.terminate(); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------- 题库管理 / 导出 ---------------- */

  function openBankSheet() {
    renderBankSheet();
    openMask('bankMask');
  }

  function renderBankSheet() {
    const list = $('#bankList');
    list.innerHTML = '';
    if (!S.banks.length) {
      list.appendChild(el('div', 'empty', '还没有题库，点击下方「导入新题库」。'));
      return;
    }
    S.banks.forEach(function (b) {
      const row = el('div', 'bank-row' + (b.id === S.activeId ? ' active' : ''));
      const info = el('div', 'bank-info');
      info.appendChild(el('div', 'bank-row-name', b.name));
      info.appendChild(el('div', 'bank-row-meta', b.questions.length + ' 题 · 已练 ' + Object.keys(b.stats || {}).length + ' · 易错 ' + wrongCountOf(b)));
      row.appendChild(info);
      if (b.id === S.activeId) row.appendChild(el('span', 'bank-check', '✓'));
      const del = el('button', 'bank-del', '🗑');
      del.onclick = function (e) {
        e.stopPropagation();
        if (!window.confirm('删除题库「' + b.name + '」？删除后无法恢复。')) return;
        S.banks = S.banks.filter(function (x) { return x.id !== b.id; });
        if (S.activeId === b.id) S.activeId = S.banks.length ? S.banks[0].id : '';
        save();
        renderBankSheet();
        renderHome();
        toast('已删除');
      };
      row.appendChild(del);
      row.onclick = function () {
        S.activeId = b.id;
        save();
        closeMask('bankMask');
        renderHome();
        toast('已切换到「' + b.name + '」');
      };
      list.appendChild(row);
    });
  }

  function clearActiveBank() {
    const b = activeBank();
    if (!b) { toast('还没有题库'); return; }
    if (!window.confirm('清空题库「' + b.name + '」的全部题目和进度？')) return;
    b.questions = [];
    b.wrongIds = [];
    b.stats = {};
    b.seqIndex = 0;
    b.reciteIndex = 0;
    save();
    renderBankSheet();
    renderHome();
    toast('已清空');
  }

  function exportBank() {
    const b = activeBank();
    if (!b || !b.questions.length) { toast('当前没有可导出的题目'); return; }
    const data = {
      name: b.name,
      exportedAt: new Date().toISOString(),
      questions: b.questions.map(function (q) {
        return {
          question: q.stem,
          type: q.type === 'text' ? '简答' : (q.type === 'multi' ? '多选' : (q.judge ? '判断' : '单选')),
          options: q.options.map(function (o) { return o.k + '. ' + o.t; }),
          answer: q.answer,
          explanation: q.explanation || ''
        };
      })
    };
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = String(b.name || '题库').replace(/[\\/:*?"<>|]/g, '_') + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      toast('已导出 JSON 题库');
    } catch (e) { toast('导出失败'); }
  }

  /* ---------------- 初始化 ---------------- */

  function bindEvents() {
    $('#btnSeq').onclick = function () { startPractice('seq'); };
    $('#btnRandom').onclick = function () { startPractice('random'); };
    $('#btnWrong').onclick = function () { startPractice('wrong'); };
    $('#btnRecite').onclick = function () { startPractice('recite'); };
    $('#btnImport').onclick = function () { openImport('file'); };
    $('#btnPasteQuick').onclick = function () { openImport('paste'); };
    $('#btnExport').onclick = exportBank;
    $('#btnManage').onclick = openBankSheet;
    $('#bankBtn').onclick = openBankSheet;
    $('#btnBack').onclick = function () { session = null; renderHome(); };
    $('#btnReset').onclick = resetCurrentSession;
    $('#btnNewImport').onclick = function () { closeMask('bankMask'); openImport('file'); };
    $('#btnClearBank').onclick = clearActiveBank;

    $$('#importTabs button').forEach(function (b) {
      b.onclick = function () { setImportTab(b.dataset.tab); };
    });
    $$('#importMask input[name="dest"]').forEach(function (r) { r.onchange = updateDestUI; });
    $('#confirmImport').onclick = confirmImport;
    $('#parsePasteBtn').onclick = parsePaste;

    $('#pickBtn').onclick = function () { $('#fileInput').click(); };
    $('#fileInput').onchange = async function (e) {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await handleFiles(files);
    };

    $$('.mask').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) closeMask(m.id); });
    });
    $$('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeMask(b.dataset.close); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        $$('.mask:not(.hidden)').forEach(function (m) { closeMask(m.id); });
      }
    });
  }

  function boot() {
    load();
    S.banks = (S.banks || []).filter(function (b) { return b && Array.isArray(b.questions); });
    S.banks.forEach(function (b) {
      if (!Array.isArray(b.wrongIds)) b.wrongIds = [];
      if (!b.stats || typeof b.stats !== 'object') b.stats = {};
      if (typeof b.seqIndex !== 'number') b.seqIndex = 0;
      if (typeof b.reciteIndex !== 'number') b.reciteIndex = 0;
    });
    if (!S.seeded) {
      S.seeded = true;
      save();
    }
    if (!S.banks.some(function (b) { return b.id === S.activeId; })) S.activeId = S.banks.length ? S.banks[0].id : '';
    bindEvents();
    renderHome();
  }

  boot();
})();
