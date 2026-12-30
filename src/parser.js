/* ============================================================
 * 刷题小屋 · 题目解析核心（无 DOM 依赖，可在浏览器 / Node 中运行）
 * 支持：txt / md / json / csv / tsv / docx / xlsx（文字解析）
 * ============================================================ */

function normalizeText(input) {
  let text = String(input == null ? '' : input);
  text = text.replace(/^\uFEFF/, '');
  text = text.replace(/\r\n?/g, '\n');
  text = text.replace(/\u00a0|\u3000/g, ' ');
  // 全角英数字转半角
  text = text.replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
  });
  text = text.replace(/[ \t]+$/gm, '');
  return text;
}

function stripMarkdown(text) {
  return text
    .replace(/```[a-zA-Z0-9_-]*\n?/g, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+(?=[A-Ha-h]\s*[.、．)）:：])/gm, '')
    .replace(/^\s*[-*+]\s+(?=[（(][A-H][）)])/gm, '');
}

function shortText(s, n) {
  s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function hashStr(s) {
  let h = 5381;
  s = String(s);
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

/* ---------------- 基础识别 ---------------- */

function judgeLetter(s) {
  let t = String(s == null ? '' : s).trim();
  t = t.replace(/^[（(\[【]\s*/, '').replace(/\s*[）)\]】]$/, '');
  t = t.replace(/[。．.，,;；!！]+$/, '').trim();
  if (/^(对|正确|√|✓|✔|T|TRUE|是|Y|YES)$/i.test(t)) return '对';
  if (/^(错|错误|×|✗|✘|X|FALSE|F|否|N|NO)$/i.test(t)) return '错';
  return '';
}

function findAnswerMarker(text) {
  let best = null;
  const re1 = /(?:[（(]\s*)?(?:[\[【（(]\s*(?:参考)?(?:正确答案|答案)\s*[\]】）)]|(?:参考)?(?:正确答案|答案)\s*[:：]|(?:Answer|ANS)\s*[:：])\s*[）)]?/gi;
  let m = re1.exec(text);
  if (m) best = { start: m.index, end: m.index + m[0].length };
  const re2 = /(^|[\s。．.!！?？;；:：,，、）)])(答)\s*[:：]/gm;
  m = re2.exec(text);
  if (m) {
    const s = m.index + m[1].length;
    const e = m.index + m[0].length;
    if (!best || s < best.start) best = { start: s, end: e };
  }
  return best;
}

/* 从“答案：A、C”这类文本开头提取选项字母 */
function lettersFromAnswer(ansText, optionKeys) {
  let s = String(ansText == null ? '' : ansText).trim();
  s = s.replace(/^[（(\[]\s*/, '');
  s = s.replace(/^(?:应选|故选|选择|选|答案选)\s*/, '');
  let chunk = '';
  for (const ch of s) {
    if (/[A-Ha-h]/.test(ch) || /[\s、,，/;；和及与&]/.test(ch)) chunk += ch;
    else break;
  }
  const tokens = chunk.split(/[\s、,，/;；和及与&]+/).filter(Boolean);
  const letters = [];
  for (const tk of tokens) {
    if (/^[A-Ha-h]$/.test(tk)) letters.push(tk.toUpperCase());
    else if (/^[A-H]{2,8}$/.test(tk)) letters.push.apply(letters, tk.split(''));
    else break;
  }
  const uniq = Array.from(new Set(letters)).filter(function (l) {
    return optionKeys.indexOf(l) >= 0;
  }).sort();
  return uniq;
}

function extractOptions(text) {
  function evalFrom(ms, startIdx) {
    const opts = [];
    for (let i = startIdx; i < ms.length; i++) {
      const expected = String.fromCharCode(65 + opts.length);
      if (ms[i].key !== expected) continue;
      const nextStart = (i + 1 < ms.length) ? ms[i + 1].start : text.length;
      const content = text.slice(ms[i].contentStart, nextStart).replace(/\s+/g, ' ').trim();
      if (!content) return null;
      opts.push({ k: expected, t: content });
      if (opts.length >= 8) break;
    }
    if (opts.length < 2) return null;
    return opts;
  }
  function fromMatches(ms) {
    // 题干末尾可能带有 “（A）” 这样的括号答案，会被误认成第一个选项 A。
    // 逐个尝试每个 A 作为起点，选能提取出最多完整选项的那组。
    let bestOpts = null;
    let bestStart = -1;
    for (let i = 0; i < ms.length; i++) {
      if (ms[i].key !== 'A') continue;
      const opts = evalFrom(ms, i);
      if (opts && (!bestOpts || opts.length > bestOpts.length)) {
        bestOpts = opts;
        bestStart = i;
      }
    }
    if (!bestOpts) return null;
    return { stem: text.slice(0, ms[bestStart].start).trim(), options: bestOpts };
  }

  const re = /(^|[\s　。．!！?？;；:：,，）)])(?:[（(]\s*([A-H])\s*[)）]|([A-Ha-h])\s*[.、．)）:：])/g;
  const ms = [];
  let m;
  while ((m = re.exec(text))) {
    const key = (m[2] || m[3]).toUpperCase();
    const markerStart = m.index + m[1].length;
    ms.push({ key: key, start: markerStart, contentStart: m.index + m[0].length });
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  const first = fromMatches(ms);
  if (first) return first;

  // 兜底：行内 “（A）xxx（B）xxx” 形式（前面没有空格/换行）
  const reP = /[（(]\s*([A-H])\s*[)）]/g;
  const msP = [];
  while ((m = reP.exec(text))) {
    msP.push({ key: m[1].toUpperCase(), start: m.index, contentStart: m.index + m[0].length });
    if (reP.lastIndex === m.index) reP.lastIndex++;
  }
  const paren = fromMatches(msP);
  if (paren) return paren;

  // 兜底：选项之间没有任何空格，如 “A.甲B.乙C.丙D.丁”
  const reAny = /([A-Ha-h])\s*[.、．)）:：]/g;
  const msAny = [];
  while ((m = reAny.exec(text))) {
    msAny.push({ key: m[1].toUpperCase(), start: m.index, contentStart: m.index + m[0].length });
    if (reAny.lastIndex === m.index) reAny.lastIndex++;
  }
  return fromMatches(msAny);
}

function isJudgeOptions(opts) {
  if (!opts || opts.length !== 2) return false;
  const a = judgeLetter(opts[0].t);
  const b = judgeLetter(opts[1].t);
  return (a === '对' && b === '错') || (a === '错' && b === '对');
}

/* ---------------- 答案解析区（文末“参考答案”） ---------------- */

function parseAnswerKey(tail) {
  const keys = {};
  let m;
  const rangeRe = /(\d{1,4})\s*[-~—–至]\s*(\d{1,4})\s*[.、．:：]?\s*([A-Ha-h]{2,}|[对错√×]{2,})(?![A-Za-z0-9])/g;
  const ranges = [];
  while ((m = rangeRe.exec(tail))) {
    const a = +m[1], b = +m[2], str = m[3];
    if (b - a + 1 === str.length) {
      for (let k = 0; k < str.length; k++) keys[a + k] = str[k];
      ranges.push(m[0]);
    }
  }
  let rest = tail;
  ranges.forEach(function (r) { rest = rest.split(r).join(' '); });
  const pairRe = /(\d{1,4})\s*[.、．:：)）、]?\s*([A-Ha-h]{1,8}|对|错|正确|错误|√|×|T|F)(?=\s|$|[，,;；、])/g;
  while ((m = pairRe.exec(rest))) {
    keys[+m[1]] = m[2];
  }
  return { keys: keys };
}

function extractAnswerAppendix(text) {
  const lines = text.split('\n');
  const start = Math.max(0, lines.length - 500);
  for (let i = start; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s) continue;
    const isHeading =
      /^(?:参考)?答案(?:及解析|与解析|部分|汇总|速查)?\s*[:：]?$/.test(s) ||
      /^(?:参考)?答案(?:及解析|与解析)\s*[:：]?$/.test(s) ||
      /^(?:参考)?答案\s*[:：]\s*(?:\d|[A-Ha-h]|对|错|√|×)/.test(s) ||
      /^参考答案\s*[:：]/.test(s);
    if (!isHeading) continue;
    const tail = lines.slice(i).join('\n');
    const parsed = parseAnswerKey(tail);
    if (Object.keys(parsed.keys).length >= 2) {
      return { text: lines.slice(0, i).join('\n'), keys: parsed.keys };
    }
  }
  return { text: text, keys: null };
}

/* ---------------- 分段 ---------------- */

function isSectionHeading(line) {
  const s = line.trim();
  if (!s || s.length > 32) return false;
  if (/[?？]/.test(s)) return false;
  if (findAnswerMarker(s)) return false;
  return /^(?:第[一二三四五六七八九十百\d]+(?:部分|章|节|篇|单元)|[一二三四五六七八九十]+[、.．])/.test(s) ||
    /^(?:单项选择|多项选择|选择题|单选题|多选题|判断题|填空题|简答题|问答题|名词解释|计算题|综合题|论述题)(?:题)?\s*[（(]?.*$/.test(s);
}

function sectionTypeOf(line) {
  const s = line.trim();
  if (!isSectionHeading(line)) return '';
  if (/多选|多项选择|多项选择题|多选题/.test(s)) return 'multi';
  if (/单选|单项选择|单项选择题|单选题/.test(s)) return 'single';
  if (/判断/.test(s)) return 'judge';
  if (/名词解释|概念解释|术语解释/.test(s)) return 'term';
  if (/填空/.test(s)) return 'fill';
  if (/简答|问答|论述|案例分析|综合应用|综合题|应用题|计算|设计题/.test(s)) return 'text';
  if (/选择题/.test(s)) return 'single';
  return '';
}

/* 每道题前面的题型标签，如 【判断题】1. …… / （单选）2、…… */
const LEAD_TAG_RE = /^\s*[【\[（(]\s*(?:单项选择|多项选择|单选题|多选题|选择题|判断题|简答题|填空题|问答题|名词解释|论述题|计算题|综合题|单选|多选|判断|简答|填空|问答|名词解释|论述|计算|综合)\s*[】\]）)]\s*/;

function splitByNumber(lines, re) {
  const blocks = [];
  let cur = null;
  let lastNum = 0;
  let afterHeading = false;
  let currentSection = '';
  for (const line of lines) {
    if (isSectionHeading(line)) {
      currentSection = sectionTypeOf(line);
      if (cur) afterHeading = true;
      continue;
    }
    const tag = LEAD_TAG_RE.exec(line);
    const body = tag ? line.slice(tag[0].length) : line;
    const m = re.exec(body);
    let start = false;
    let n = 0;
    if (m) {
      n = +(m[1] || m[2] || m[3] || 0);
      if (!cur) start = true;
      else if (afterHeading) start = true;
      else if (n > lastNum) start = true;
      else if (n === 1 && lastNum >= 1 && blocks.length > 0) start = true;
    }
    if (start) {
      if (cur) blocks.push(cur);
      // 保留题型标签（交给 buildQuestion 识别），只去掉题号
      cur = { num: n, lines: [(tag ? tag[0] : '') + body.slice(m[0].length)], section: currentSection };
      lastNum = n;
      afterHeading = false;
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  if (cur) blocks.push(cur);
  return blocks.map(function (b) {
    return { num: b.num, text: b.lines.join('\n').trim(), section: b.section || '' };
  }).filter(function (b) { return b.text; });
}

function splitBlocks(text, opts) {
  opts = opts || {};
  const lines = text.split('\n');
  const plainRe = /^\s*(?:第\s*(\d{1,4})\s*题\s*[:：、．.]?\s*|(\d{1,4})\s*[.、．)）]\s*|(?:题目|问题)\s*(\d{1,4})\s*[:：、．.]?\s*)/;
  const parenRe = /^\s*[（(]\s*(\d{1,4})\s*[)）]\s*/;
  const hasPlain = lines.some(function (l) {
    const tag = LEAD_TAG_RE.exec(l);
    return plainRe.test(tag ? l.slice(tag[0].length) : l);
  });
  const hasParen = lines.some(function (l) { return parenRe.test(l); });

  if (hasPlain) {
    const blocks = splitByNumber(lines, plainRe);
    if (blocks.length) return blocks;
  }
  if (hasParen) {
    const blocks = splitByNumber(lines, parenRe);
    if (blocks.length) {
      const withAns = blocks.filter(function (b) { return !!findAnswerMarker(b.text); }).length;
      if (opts.appendix || blocks.length < 4 || withAns >= blocks.length * 0.6) return blocks;
    }
  }
  // 空行分段
  const paras = [];
  let buf = [];
  let currentSection = '';
  function flush() {
    const s = buf.join('\n').trim();
    if (s) paras.push({ text: s, section: currentSection });
    buf = [];
  }
  for (const line of lines) {
    if (isSectionHeading(line)) {
      flush();
      currentSection = sectionTypeOf(line);
      continue;
    }
    if (!line.trim()) flush();
    else buf.push(line);
  }
  flush();
  return paras.map(function (p, i) {
    return { num: i + 1, text: p.text, section: p.section || '' };
  });
}

/* ---------------- 单题解析 ---------------- */

function tidyStem(s) {
  let t = String(s == null ? '' : s).replace(/\r/g, '');
  t = t.split('\n').map(function (x) {
    return x.replace(/[ \t]+/g, ' ').trim();
  }).filter(Boolean).join('\n');
  t = t.replace(/^(?:题目|问题|题干)\s*\d*\s*[:：]\s*/, '');
  return t.trim();
}

function tidyAnswer(s) {
  return String(s == null ? '' : s).replace(/\r/g, '').split('\n').map(function (x) {
    return x.replace(/[ \t]+/g, ' ').trim();
  }).join('\n').trim();
}

function firstOptionStart(text) {
  const re = /(^|[\s　。．!！?？;；:：,，）)])[Aa]\s*[.、．)）:：]/g;
  let m;
  while ((m = re.exec(text))) {
    const pos = m.index + m[1].length;
    const before = text.slice(0, pos);
    const after = text.slice(pos + 1);
    // 题干括号里的答案（如“（ A ）”“(A)”“（ A、B ）”）不是选项起点
    if (/[（(【\[]\s*$/.test(before) &&
        /^\s*(?:[、,，;；]\s*[A-Ha-h]\s*)*(?:[）)】\]])/.test(after)) {
      continue;
    }
    return pos;
  }
  return -1;
}

function hasParenOptionSequence(text) {
  const re = /[（(]\s*([A-H])\s*[)）]/g;
  let m;
  let count = 0;
  while ((m = re.exec(text))) {
    const expected = String.fromCharCode(65 + count);
    if (m[1] === expected) {
      count++;
      if (count >= 2) return true;
    }
  }
  return false;
}

function findEmbeddedAnswer(text, hint, skipChoice, allowMid) {
  const trimmedEnd = text.replace(/\s+$/, '').length;
  const cands = [];
  if (hint !== 'judge' && !skipChoice) {
    const reC = /[（(【\[]\s*([A-Ha-h](?:[\s、,，;；]*[A-Ha-h])*)\s*[）)】\]]/g;
    let m;
    while ((m = reC.exec(text))) {
      const raw = m[1];
      const letters = raw.replace(/[\s、,，;；]/g, '').toUpperCase();
      if (!/^[A-H]+$/.test(letters)) continue;
      const atEnd = (m.index + m[0].length) === trimmedEnd;
      const hasSep = /[\s、,，;；]/.test(raw);
      if (!hint && !atEnd && !allowMid) continue;
      if (!hint && !atEnd && letters.length > 1 && !hasSep) continue;
      if (hint === 'single' && letters.length > 1 && !atEnd) continue;
      if (hint === 'multi' && letters.length > 1 && !hasSep && !atEnd) continue;
      cands.push({ type: 'choice', answer: letters, start: m.index, end: m.index + m[0].length, atEnd: atEnd });
    }
  }
  if (hint === 'judge' || !hint) {
    const reJ = /[（(【\[]\s*(对|错|正确|错误|√|×|✓|✗|T|F|True|False|是|否)\s*[）)】\]]/gi;
    let m;
    while ((m = reJ.exec(text))) {
      const atEnd = (m.index + m[0].length) === trimmedEnd;
      if (!hint && !atEnd) continue;
      cands.push({ type: 'judge', answer: m[1], start: m.index, end: m.index + m[0].length, atEnd: atEnd });
    }
  }
  if (!cands.length) return null;
  let pool = cands;
  if (hint === 'single' || hint === 'multi') pool = cands.filter(function (c) { return c.type === 'choice'; });
  else if (hint === 'judge') pool = cands.filter(function (c) { return c.type === 'judge'; });
  if (!pool.length) return null;
  const endCands = pool.filter(function (c) { return c.atEnd; });
  const arr = endCands.length ? endCands : pool;
  return arr[arr.length - 1];
}

function parseBlock(text, num, sectionHint) {
  let t = String(text == null ? '' : text).replace(/^\s+|\s+$/g, '');
  if (!t) return null;
  const hint = sectionHint || '';
  let stemPart = t;
  let ansPart = '';
  let explicit = false;
  const am = findAnswerMarker(t);
  if (am) {
    explicit = true;
    stemPart = t.slice(0, am.start);
    ansPart = t.slice(am.end);
  }

  // 无“答案：”时，从题干括号中识别答案，如 （A）、（A、B、C）、（对）
  if (!explicit && (hint === 'single' || hint === 'multi' || hint === 'judge' || hint === '')) {
    const optStart = firstOptionStart(t);
    const regionEnd = optStart >= 0 ? optStart : t.length;
    const region = t.slice(0, regionEnd);
    const skipChoice = hasParenOptionSequence(region);
    const found = findEmbeddedAnswer(region, hint, skipChoice, optStart >= 0);
    if (found) {
      ansPart = found.answer;
      t = t.slice(0, found.start) + '（ ）' + t.slice(found.end);
      stemPart = t;
    }
  }

  // 选项之后、整个题块末尾还可能有括号答案，如 “D. 丁\n（B）”
  if (!explicit && !ansPart && firstOptionStart(t) >= 0 &&
      (hint === '' || hint === 'single' || hint === 'multi' || hint === 'judge')) {
    const endToken = findEmbeddedAnswer(t, '', false, false);
    if (endToken) {
      ansPart = endToken.answer;
      t = t.slice(0, endToken.start) + t.slice(endToken.end);
      stemPart = t;
    }
  }

  // 名词解释：没有“答：”时，用第一个冒号分隔术语和解释
  if (!explicit && !ansPart && hint === 'term') {
    const tm = /^([^\n：:]{1,60})\s*[：:]\s*([\s\S]+)$/.exec(t);
    if (tm && tm[1].trim() && tm[2].trim()) {
      stemPart = tm[1].trim();
      ansPart = tm[2].trim();
    }
  }

  // 主观题：没有“答：”时，把第一段作为题干，后续段落作为答案
  if (!explicit && !ansPart && hint === 'text') {
    const lines = t.split('\n');
    let splitIdx = -1;
    // 优先找答案特征行（设计任务、基本要求、总体思路、系统组成等）
    for (let i = 1; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (/^(?:答|解|设计任务|基本要求|总体思路|系统组成|功能模块|原理|应用|分析|步骤|方案)(?:\s*[：:]|\s+)/.test(ln)) {
        splitIdx = i; break;
      }
    }
    if (splitIdx < 0) {
      for (let i = 0; i < lines.length - 1; i++) {
        const ln = lines[i].trim();
        if (!ln) continue;
        if (/[?？。.!！:：]\s*$/.test(ln)) { splitIdx = i + 1; break; }
      }
    }
    if (splitIdx < 0 && lines.length > 1) splitIdx = 1;
    if (splitIdx > 0) {
      const stemLines = lines.slice(0, splitIdx).join('\n').trim();
      const ansLines = lines.slice(splitIdx).join('\n').trim();
      if (stemLines && ansLines) {
        stemPart = stemLines;
        ansPart = ansLines;
      }
    }
  }

  const ex = extractOptions(stemPart);
  let stem = ex ? ex.stem : stemPart;
  let options = ex ? ex.options : null;

  // 有些题库把答案写在所有选项之后，如最后一行 “（B）”
  if (!explicit && !ansPart && options && options.length >= 2) {
    const last = options[options.length - 1];
    const tail = findEmbeddedAnswer(last.t, '', false, false);
    if (tail && tail.atEnd) {
      ansPart = tail.answer;
      last.t = (last.t.slice(0, tail.start) + '（ ）' + last.t.slice(tail.end)).trim();
    }
  }

  let explanation = '';
  const em = /(?:【\s*(?:解析|分析|说明|解释)\s*】|(?:解析|分析|解释|说明)\s*[:：]|Explanation\s*[:：])/i.exec(ansPart);
  if (em) {
    const before = ansPart.slice(0, em.index).trim();
    if (options || (before && before.length <= 12)) {
      explanation = ansPart.slice(em.index + em[0].length);
      ansPart = ansPart.slice(0, em.index);
    }
  }

  return {
    stem: tidyStem(stem),
    options: options,
    answerText: tidyAnswer(ansPart),
    explanation: tidyAnswer(explanation),
    num: num || 0
  };
}

function buildQuestion(raw, num) {
  let stem = tidyStem(raw.stem || '');
  if (!stem) return { error: '题干为空' };
  let typeHint = String(raw.typeHint || '');

  // 题目标签：【单选题】/（多选）等
  const leadTag = /^\s*[【\[（(]\s*(单选|多选|判断|简答|填空|问答|名词解释|多项选择|单项选择|论述|计算)\s*题?\s*[】\]）)]\s*/.exec(stem);
  if (leadTag) {
    if (!typeHint) typeHint = leadTag[1];
    stem = stem.slice(leadTag[0].length).trim();
  }
  if (!typeHint) {
    const anyTag = /[【\[（(]\s*(单选|多选|判断|简答|填空|问答|名词解释|多项选择|单项选择|论述|计算)\s*题?\s*[】\]）)]/.exec(stem);
    if (anyTag) {
      typeHint = anyTag[1];
      stem = (stem.slice(0, anyTag.index) + stem.slice(anyTag.index + anyTag[0].length)).replace(/\s+/g, ' ').trim();
    }
  }
  if (!stem) return { error: '题干为空' };

  let options = [];
  if (Array.isArray(raw.options)) {
    options = raw.options.map(function (o, i) {
      const k = String(o && (o.k || o.key) || String.fromCharCode(65 + i)).toUpperCase().trim();
      let t = String(o && (o.t != null ? o.t : (o.text != null ? o.text : (o.value != null ? o.value : '')))).trim();
      const mk = new RegExp('^' + k + '\\s*[.、．)）:：]\\s*');
      if (mk.test(t)) t = t.replace(mk, '').trim();
      return { k: k, t: t.replace(/\s+/g, ' ') };
    }).filter(function (o) { return o.t; });
    const keys = options.map(function (o) { return o.k; });
    const bad = options.some(function (o) { return !/^[A-H]$/.test(o.k); }) || new Set(keys).size !== keys.length;
    if (bad) {
      options.forEach(function (o, i) { o.k = String.fromCharCode(65 + i); });
    }
  }

  let ansText = String(raw.answerText != null ? raw.answerText : (raw.answer != null ? raw.answer : '')).trim();
  let answer = '';
  let type = 'text';
  let judge = false;
  let finalOptions = [];

  if (options.length >= 2) {
    const optKeys = options.map(function (o) { return o.k; });
    let letters = lettersFromAnswer(ansText, optKeys);
    if (!letters.length) {
      const normAns = ansText.replace(/\s+/g, '');
      if (normAns) {
        const hit = options.find(function (o) {
          const t = o.t.replace(/\s+/g, '');
          return t === normAns || normAns === (o.k + t);
        });
        if (hit) letters = [hit.k];
      }
    }
    if (!letters.length) {
      const jl = judgeLetter(ansText);
      if (jl) {
        const idx = options.findIndex(function (o) { return judgeLetter(o.t) === jl; });
        if (idx >= 0) letters = [options[idx].k];
      }
    }
    if (!letters.length) return { error: '无法识别答案' };
    answer = letters.join('');
    const multiHint = /多选|多项|multiple|multi/i.test(typeHint);
    type = (letters.length > 1 || multiHint) ? 'multi' : 'single';
    judge = isJudgeOptions(options);
    finalOptions = options;
  } else {
    const jl = judgeLetter(ansText);
    const textHint = /简答|问答|名词|论述|计算|填空|案例|综合|应用|分析|设计|概念|术语|essay|fill/i.test(typeHint);
    if (/判断/.test(typeHint) || (!textHint && jl)) {
      if (!jl) return { error: '判断题答案无法识别' };
      finalOptions = [{ k: 'A', t: '正确' }, { k: 'B', t: '错误' }];
      answer = jl === '对' ? 'A' : 'B';
      type = 'single';
      judge = true;
    } else {
      if (!ansText) return { error: '缺少答案' };
      finalOptions = [];
      answer = ansText.split('\n').map(function (x) { return x.replace(/[ \t]+/g, ' ').trim(); }).join('\n').trim();
      type = 'text';
    }
  }

  const explanation = tidyAnswer(raw.explanation || '');
  const id = 'q' + hashStr([
    stem,
    finalOptions.map(function (o) { return o.k + '|' + o.t; }).join('|'),
    answer
  ].join('§'));

  return {
    id: id,
    num: num || 0,
    type: type,
    judge: judge,
    stem: stem,
    options: finalOptions,
    answer: answer,
    explanation: explanation
  };
}

/* ---------------- 文本入口 ---------------- */

function dedupeQuestions(qs, warnings) {
  const seen = new Set();
  const out = [];
  for (const q of qs) {
    if (seen.has(q.id)) {
      if (warnings) warnings.push('重复题目已去重：' + shortText(q.stem, 24));
      continue;
    }
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

function parseRawText(input, opts) {
  opts = opts || {};
  const warnings = [];
  let text = normalizeText(input);
  text = stripMarkdown(text);
  const appendix = extractAnswerAppendix(text);
  text = appendix.text;
  const blocks = splitBlocks(text, { appendix: !!appendix.keys });
  const questions = [];
  if (!blocks.length) warnings.push('没有识别到题目（需要题号或空行分隔）');
  for (const blk of blocks) {
    const raw = parseBlock(blk.text, blk.num, blk.section);
    if (!raw) {
      warnings.push('第 ' + blk.num + ' 段无法识别：' + shortText(blk.text, 26));
      continue;
    }
    if (!raw.typeHint && blk.section) {
      raw.typeHint = { single: '单选', multi: '多选', judge: '判断', term: '名词解释', fill: '填空', text: '简答' }[blk.section] || '';
    }
    if (!raw.answerText) {
      const k = appendix.keys ? appendix.keys[blk.num] : null;
      if (k) {
        if (/^[A-Ha-h]{1,8}$/.test(k) && !(raw.options && raw.options.length >= 2)) {
          warnings.push('第 ' + blk.num + ' 题缺少选项，已跳过');
          continue;
        }
        raw.answerText = k;
      }
    }
    if (!raw.answerText) {
      warnings.push('第 ' + blk.num + ' 题没有答案，已跳过：' + shortText(raw.stem || blk.text, 26));
      continue;
    }
    const q = buildQuestion(raw, blk.num);
    if (!q || q.error) {
      warnings.push('第 ' + blk.num + ' 题' + (q && q.error ? q.error : '解析失败') + '，已跳过：' + shortText(raw.stem || blk.text, 26));
      continue;
    }
    questions.push(q);
  }
  return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
}

/* ---------------- CSV / TSV / 表格 ---------------- */

function detectDelimiter(text) {
  const sample = text.split('\n').slice(0, 10).join('\n');
  const chars = ['\t', ',', ';', '|'];
  let best = ',';
  let max = 0;
  for (const ch of chars) {
    let n = 0;
    for (const c of sample) if (c === ch) n++;
    if (n > max) { max = n; best = ch; }
  }
  return best;
}

function parseDelimited(text, delim) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else cell += c;
    } else if (c === '"') {
      inQ = true;
    } else if (c === delim) {
      row.push(cell); cell = '';
    } else if (c === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else if (c === '\r') {
      /* skip */
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

function rowsToQuestions(rows) {
  const warnings = [];
  const questions = [];
  if (!rows || !rows.length) return { questions: questions, warnings: warnings };
  const norm = rows[0].map(function (c) {
    return String(c == null ? '' : c).replace(/^\uFEFF/, '').trim().toLowerCase().replace(/\s+/g, '');
  });
  function findIdx(re) { return norm.findIndex(function (h) { return re.test(h); }); }
  const iStem = findIdx(/^(题目|问题|题干|试题|题目内容|问题内容|question|stem|title|content|q)$/);
  const iAns = findIdx(/^(答案|正确答案|参考答案|标准答案|answer|correctanswer|correct|key)$/);
  const iExpl = findIdx(/^(解析|分析|说明|解释|答案解析|explanation|analysis)$/);
  const iType = findIdx(/^(题型|类型|type)$/);
  const iOptGroup = findIdx(/^(选项|options?|alloptions)$/);
  const optCols = [];
  norm.forEach(function (h, i) {
    const m = h.match(/^(?:选项|option)?([a-h])$/);
    if (m && i !== iStem && i !== iAns) optCols.push({ k: m[1].toUpperCase(), i: i });
  });

  if (iStem >= 0 && iAns >= 0) {
    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r].map(function (c) { return String(c == null ? '' : c).trim(); });
      if (!cells.some(Boolean)) continue;
      const raw = {
        stem: cells[iStem] || '',
        options: [],
        answerText: cells[iAns] || '',
        explanation: iExpl >= 0 ? cells[iExpl] || '' : '',
        typeHint: iType >= 0 ? cells[iType] || '' : ''
      };
      optCols.forEach(function (oc) {
        if (cells[oc.i]) raw.options.push({ k: oc.k, t: cells[oc.i] });
      });
      if (!raw.options.length && iOptGroup >= 0 && cells[iOptGroup]) {
        const cell = String(cells[iOptGroup]).replace(/[|｜]/g, '\n');
        const ex = extractOptions(cell);
        if (ex) raw.options = ex.options;
        else {
          const parts = cell.split(/\n|[;；]/).map(function (s) { return s.trim(); }).filter(Boolean);
          if (parts.length >= 2) raw.options = parts.map(function (t, i) { return { k: String.fromCharCode(65 + i), t: t }; });
        }
      }
      if (!raw.stem) { warnings.push('表格第 ' + (r + 1) + ' 行缺少题目'); continue; }
      if (!raw.answerText) { warnings.push('表格第 ' + (r + 1) + ' 行缺少答案'); continue; }
      const q = buildQuestion(raw, r + 1);
      if (q && !q.error) questions.push(q);
      else warnings.push('表格第 ' + (r + 1) + ' 行' + (q && q.error ? '：' + q.error : '无法识别'));
    }
    return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
  }

  // 无表头：按常见列顺序猜测
  for (let r = 0; r < rows.length; r++) {
    let cells = rows[r].map(function (c) { return String(c == null ? '' : c).trim(); });
    if (!cells.some(Boolean)) continue;
    if (/^\d{1,4}$/.test(cells[0])) cells = cells.slice(1);
    if (cells.length < 2) continue;
    let iAns = -1;
    for (let i = cells.length - 1; i >= 1; i--) {
      const v = cells[i];
      if (/^[A-Ha-h]{1,8}$/.test(v) || (v && judgeLetter(v))) { iAns = i; break; }
    }
    if (iAns < 0) iAns = cells.length - 1;
    const raw = { stem: cells[0], options: [], answerText: cells[iAns], explanation: '', typeHint: '' };
    if (iAns >= 2) {
      const mid = cells.slice(1, iAns);
      const joined = mid.join('\n');
      const ex = extractOptions(joined);
      if (ex && ex.options.length >= 2 && !ex.stem.trim()) {
        raw.options = ex.options;
      } else if (mid.length === 1 && /[\n|｜;；]/.test(mid[0])) {
        const parts = mid[0].split(/[\n|｜;；]/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (parts.length >= 2) raw.options = parts.map(function (t, i) { return { k: String.fromCharCode(65 + i), t: t }; });
      } else {
        const nonEmpty = mid.filter(Boolean);
        if (nonEmpty.length === mid.length && nonEmpty.length >= 2) {
          raw.options = nonEmpty.map(function (t, i) { return { k: String.fromCharCode(65 + i), t: t }; });
        } else {
          const ex2 = extractOptions(cells[0] + '\n' + joined);
          if (ex2) { raw.stem = ex2.stem; raw.options = ex2.options; }
        }
      }
    }
    if (iAns < cells.length - 1) raw.explanation = cells.slice(iAns + 1).filter(Boolean).join('\n');
    if (!raw.stem) continue;
    const q = buildQuestion(raw, r + 1);
    if (q && !q.error) questions.push(q);
    else warnings.push('表格第 ' + (r + 1) + ' 行' + (q && q.error ? '：' + q.error : '无法识别'));
  }
  return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
}

function questionsFromCsvText(text, delimiter) {
  const t = normalizeText(text);
  const d = delimiter || detectDelimiter(t);
  return rowsToQuestions(parseDelimited(t, d));
}

/* ---------------- JSON ---------------- */

function jsonToQuestions(obj) {
  let arr = Array.isArray(obj) ? obj : (obj && (obj.questions || obj.data || obj.list || obj.items || obj.questionBank));
  if (arr && !Array.isArray(arr) && Array.isArray(arr.questions)) arr = arr.questions;
  if (!Array.isArray(arr) && obj && typeof obj === 'object' &&
      (obj.question != null || obj.stem != null || obj.title != null || obj.q != null || obj.题干 != null)) {
    arr = [obj];
  }
  if (!Array.isArray(arr)) throw new Error('JSON 结构不支持（需要题目数组）');
  const warnings = [];
  const questions = [];
  arr.forEach(function (it, idx) {
    try {
      if (typeof it === 'string') {
        const r = parseRawText(it);
        questions.push.apply(questions, r.questions);
        warnings.push.apply(warnings, r.warnings);
        return;
      }
      if (!it || typeof it !== 'object') return;
      const stem = it.question != null ? it.question : (it.stem != null ? it.stem : (it.title != null ? it.title : (it.content != null ? it.content : (it.q != null ? it.q : (it.题干 != null ? it.题干 : (it.题目 != null ? it.题目 : (it.问题 != null ? it.问题 : (it.text != null ? it.text : ''))))))));
      const optionsRaw = it.options != null ? it.options : (it.choices != null ? it.choices : (it.选项 != null ? it.选项 : it.opts));
      const options = [];
      if (Array.isArray(optionsRaw)) {
        optionsRaw.forEach(function (o, i) {
          if (o == null) return;
          if (typeof o === 'object') {
            const ok = o.key != null ? o.key : (o.k != null ? o.k : (o.label != null ? o.label : String.fromCharCode(65 + i)));
            let ot = '';
            if (o.text != null) ot = o.text;
            else if (o.value != null) ot = o.value;
            else if (o.content != null) ot = o.content;
            else if (o.option != null) ot = o.option;
            else if (o.t != null) ot = o.t;
            options.push({ k: String(ok).toUpperCase(), t: String(ot) });
          } else {
            const s = String(o).trim();
            const m = /^([A-Ha-h])\s*[.、．)）:：]\s*(.+)$/.exec(s);
            if (m) options.push({ k: m[1].toUpperCase(), t: m[2] });
            else options.push({ k: String.fromCharCode(65 + i), t: s });
          }
        });
      } else if (optionsRaw && typeof optionsRaw === 'object') {
        Object.keys(optionsRaw).forEach(function (k) { options.push({ k: k.toUpperCase(), t: String(optionsRaw[k]) }); });
      } else {
        for (const k of 'ABCDEFGH') {
          const v = it['option' + k] != null ? it['option' + k] : (it['option' + k.toLowerCase()] != null ? it['option' + k.toLowerCase()] : (it['选项' + k] != null ? it['选项' + k] : it[k]));
          if (v != null && v !== '') options.push({ k: k, t: String(v) });
        }
      }
      let ans = it.answer != null ? it.answer : (it.correct != null ? it.correct : (it.correctAnswer != null ? it.correctAnswer : (it.answerKey != null ? it.answerKey : (it.key != null ? it.key : (it.答案 != null ? it.答案 : (it.正确答案 != null ? it.正确答案 : it.ans))))));
      if (Array.isArray(ans)) {
        ans = ans.map(function (x) { return typeof x === 'number' ? String.fromCharCode(64 + x) : String(x); }).join('');
      } else if (typeof ans === 'number') {
        ans = String.fromCharCode(64 + ans);
      }
      if (ans == null) ans = '';
      let answerText = String(ans);
      if (options.length >= 2) {
        const keys = options.map(function (o) { return o.k; });
        if (!lettersFromAnswer(answerText, keys).length) {
          const normAns = answerText.replace(/\s+/g, '');
          if (normAns) {
            const hit = options.find(function (o) {
              return o.t.replace(/\s+/g, '') === normAns || normAns === (o.k + o.t.replace(/\s+/g, ''));
            });
            if (hit) answerText = hit.k;
          }
        }
      }
      const raw = {
        stem: String(stem == null ? '' : stem),
        options: options,
        answerText: answerText,
        explanation: it.explanation != null ? it.explanation : (it.analysis != null ? it.analysis : (it.explain != null ? it.explain : (it.解析 != null ? it.解析 : (it.分析 != null ? it.分析 : '')))),
        typeHint: it.type != null ? it.type : (it.题型 != null ? it.题型 : '')
      };
      if (!raw.stem.trim()) { warnings.push('第 ' + (idx + 1) + ' 条 JSON 缺少题干'); return; }
      if (!answerText.trim()) { warnings.push('第 ' + (idx + 1) + ' 条 JSON 缺少答案'); return; }
      const q = buildQuestion(raw, idx + 1);
      if (q && !q.error) questions.push(q);
      else warnings.push('第 ' + (idx + 1) + ' 条 JSON' + (q && q.error ? '：' + q.error : '无法识别'));
    } catch (e) {
      warnings.push('第 ' + (idx + 1) + ' 条 JSON 解析出错');
    }
  });
  return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
}

/* ---------------- 文本编码 ---------------- */

function decodeTextBuffer(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
    return new TextDecoder('utf-8').decode(u8.subarray(3));
  }
  if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) {
    return new TextDecoder('utf-16le').decode(u8.subarray(2));
  }
  if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) {
    return new TextDecoder('utf-16be').decode(u8.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch (e) {
    try { return new TextDecoder('gb18030').decode(u8); }
    catch (_) { return new TextDecoder('utf-8').decode(u8); }
  }
}

/* ---------------- ZIP（docx / xlsx） ---------------- */

function parseZipDirectory(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的压缩文件');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (cdOffset === 0xFFFFFFFF) throw new Error('不支持 ZIP64 文件');
  const entries = {};
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = new TextDecoder('utf-8').decode(u8.subarray(p + 46, p + 46 + nameLen));
    entries[name] = { method: method, compSize: compSize, usize: usize, localOff: localOff };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { u8: u8, dv: dv, entries: entries };
}

async function inflateRawBytes(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) { /* 尝试 pako */ }
  }
  let pk = (typeof pako !== 'undefined') ? pako : null;
  if (!pk && typeof document !== 'undefined') {
    try {
      await new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.min.js';
        s.onload = resolve;
        s.onerror = function () { reject(new Error('解压组件加载失败')); };
        document.head.appendChild(s);
      });
      pk = (typeof pako !== 'undefined') ? pako : (typeof window !== 'undefined' ? window.pako : null);
    } catch (e) { pk = null; }
  }
  if (pk && pk.inflateRaw) return pk.inflateRaw(bytes);
  throw new Error('当前浏览器不支持解压，请联网后重试');
}

async function zipReadText(buffer, name) {
  const zip = parseZipDirectory(buffer);
  const e = zip.entries[name];
  if (!e) throw new Error('文件内缺少 ' + name);
  const u8 = zip.u8, dv = zip.dv;
  const lo = e.localOff;
  if (dv.getUint32(lo, true) !== 0x04034b50) throw new Error('压缩文件损坏');
  const nameLen = dv.getUint16(lo + 26, true);
  const extraLen = dv.getUint16(lo + 28, true);
  const start = lo + 30 + nameLen + extraLen;
  let data = u8.subarray(start, start + e.compSize);
  if (e.method === 8) data = await inflateRawBytes(data);
  else if (e.method !== 0) throw new Error('不支持的压缩方式');
  return new TextDecoder('utf-8').decode(data);
}

function decodeXmlEntities(s) {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (m, ent) {
    if (ent[0] === '#') {
      const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      try { return Number.isFinite(code) ? String.fromCodePoint(code) : m; } catch (e) { return m; }
    }
    const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return map[ent] != null ? map[ent] : m;
  });
}

function wordXmlToText(xml) {
  let s = String(xml)
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<w:cr[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<w:delText[\s\S]*?<\/w:delText>/g, '')
    .replace(/<[^>]+>/g, '');
  s = decodeXmlEntities(s);
  s = s.replace(/\n+\t/g, '\t').replace(/\t+\n/g, '\n');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function extractCellText(xml) {
  let s = String(xml)
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<w:delText[\s\S]*?<\/w:delText>/g, '')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(s).trim();
}

async function docxToQuestions(buffer) {
  const xml = await zipReadText(buffer, 'word/document.xml');
  const warnings = [];
  const questions = [];
  const tables = String(xml).match(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g) || [];
  tables.forEach(function (tbl) {
    const rows = [];
    const trs = tbl.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) || [];
    trs.forEach(function (tr) {
      const cells = [];
      const tcs = tr.match(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g) || [];
      tcs.forEach(function (tc) {
        cells.push(extractCellText(tc).replace(/\n+/g, ' '));
      });
      rows.push(cells);
    });
    const r = rowsToQuestions(rows);
    questions.push.apply(questions, r.questions);
    warnings.push.apply(warnings, r.warnings);
  });
  const outside = String(xml).replace(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g, '\n');
  const text = wordXmlToText(outside);
  const r2 = parseRawText(text);
  questions.push.apply(questions, r2.questions);
  warnings.push.apply(warnings, r2.warnings);
  return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
}

function colToIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readSharedStrings(buffer, names) {
  if (names.indexOf('xl/sharedStrings.xml') < 0) return [];
  const sx = await zipReadText(buffer, 'xl/sharedStrings.xml');
  const sis = sx.match(/<si(?:\s[^>]*)?>[\s\S]*?<\/si>/g) || [];
  return sis.map(function (si) {
    const ts = si.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || [];
    return decodeXmlEntities(ts.map(function (t) { return t.replace(/<[^>]+>/g, ''); }).join(''));
  });
}

function parseSheetRows(sheetXml, shared) {
  const rows = [];
  const rowRe = /<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml))) {
    const rowTag = rm[0].slice(0, rm[0].indexOf('>') + 1);
    const rnum = /\br="(\d+)"/.exec(rowTag);
    const rowIdx = rnum ? (+rnum[1] - 1) : rows.length;
    const cells = [];
    const cellRe = /<c\b([^>]*?)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    let nextCol = 0;
    while ((cm = cellRe.exec(rm[0]))) {
      const attrs = cm[1] || cm[2] || '';
      const inner = cm[3] || '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
      const col = ref ? colToIndex(ref[1]) : nextCol;
      const tm = /\bt="([^"]+)"/.exec(attrs);
      const type = tm ? tm[1] : '';
      let val = '';
      if (type === 's') {
        const vm = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const si = vm ? parseInt(vm[1], 10) : -1;
        val = shared[si] != null ? shared[si] : '';
      } else if (type === 'inlineStr') {
        const ts = inner.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || [];
        val = decodeXmlEntities(ts.map(function (x) { return x.replace(/<[^>]+>/g, ''); }).join(''));
      } else if (type === 'b') {
        const vm = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        val = vm && vm[1].trim() === '1' ? 'TRUE' : 'FALSE';
      } else {
        const vm = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        val = vm ? decodeXmlEntities(vm[1]) : '';
      }
      cells[col] = val;
      nextCol = col + 1;
    }
    rows[rowIdx] = Array.from({ length: cells.length }, function (_, i) { return cells[i] == null ? '' : cells[i]; });
  }
  return rows;
}

async function xlsxSheetInfo(buffer) {
  const zip = parseZipDirectory(buffer);
  const names = Object.keys(zip.entries);
  const sheets = names.filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); });
  sheets.sort(function (a, b) {
    return (+(a.match(/sheet(\d+)\.xml/)[1])) - (+(b.match(/sheet(\d+)\.xml/)[1]));
  });
  return { names: names, sheets: sheets };
}

async function xlsxToRows(buffer) {
  const meta = await xlsxSheetInfo(buffer);
  const shared = await readSharedStrings(buffer, meta.names);
  for (const name of meta.sheets) {
    const rows = parseSheetRows(await zipReadText(buffer, name), shared);
    if (rows.some(function (r) { return r && r.some(function (c) { return String(c).trim(); }); })) return rows;
  }
  return [];
}

async function xlsxToQuestions(buffer) {
  const meta = await xlsxSheetInfo(buffer);
  if (!meta.sheets.length) throw new Error('找不到工作表');
  const shared = await readSharedStrings(buffer, meta.names);
  const questions = [];
  const warnings = [];
  for (const name of meta.sheets) {
    const rows = parseSheetRows(await zipReadText(buffer, name), shared);
    const clean = rows.filter(function (r) { return r && r.some(function (c) { return String(c).trim(); }); });
    if (!clean.length) continue;
    const r = rowsToQuestions(clean);
    questions.push.apply(questions, r.questions);
    warnings.push.apply(warnings, r.warnings);
  }
  if (!questions.length) warnings.push('表格中没有识别到题目');
  return { questions: dedupeQuestions(questions, warnings), warnings: warnings };
}

function htmlToText(html) {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    doc.querySelectorAll('script,style,noscript').forEach(function (n) { n.remove(); });
    return doc.body ? doc.body.innerText : doc.documentElement.textContent;
  }
  return String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, '');
}
