'use strict';
// Everything from the server, broker text above all, goes into the page as text (textContent), never as HTML.
const CSRF = document.querySelector('meta[name=csrf]').content;
const $ = (s) => document.querySelector(s);
let data = null, filter = '', current = null;
const COLOURS = { red: 'Problem', amber: 'Needs you', blue: 'Waiting on them', green: 'Finished', grey: 'Not sent' };

// Optional parts come in as null / false and groups as (nested) arrays: drop the first, flatten the second.
const kidsOf = (kids) => kids.flat(Infinity).filter((k) => k != null && k !== false).map((k) => (k instanceof Node ? k : String(k)));
const fill = (el, ...kids) => el.replaceChildren(...kidsOf(kids));

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kidsOf(kids));
  return el;
}

async function api(path, body) {
  const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FDB': CSRF }, body: JSON.stringify(body) };
  const r = await fetch(path, opts);
  const out = await r.json().catch(() => ({ error: r.status === 404 && path.startsWith('/api/')
    ? 'The dashboard server is older than this page: stop it (Ctrl+C) and start it again.' : r.status + ' ' + r.statusText }));
  if (!r.ok || out.error) throw new Error(out.error || r.statusText);
  return out;
}

function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = ''), err ? 9000 : 4000);
}

// No window.confirm(): a browser can be set to block dialogs, and then confirm() silently answers "no".
// A button asks instead: the first click turns it into the question, a second click within 8 s means yes.
function arm(button, question) {
  if (button.dataset.armed) {
    button.textContent = button.dataset.label; button.classList.remove('armed'); delete button.dataset.armed;
    return true;
  }
  button.dataset.label = button.textContent; button.dataset.armed = '1'; button.textContent = question; button.classList.add('armed');
  setTimeout(() => { if (button.dataset.armed) { button.textContent = button.dataset.label; button.classList.remove('armed'); delete button.dataset.armed; } }, 8000);
  return false;
}

// What an action did, kept on screen at the top of the request until you open something else.
function noteBox(note) {
  if (!note) return null;
  return h('div', { class: 'box c ' + (note.bad ? 'red' : 'green') + ' result' }, h('b', {}, note.text), note.result ? render(note.result) : null);
}

async function busy(button, work) {
  const label = button && button.textContent;
  if (button) { button.disabled = true; button.textContent = '…'; }
  try { return await work(); } catch (e) { toast(e.message, true); } finally { if (button) { button.disabled = false; if (button.textContent === '…') button.textContent = label; } }  // work may relabel it
}

// --- left side -----------------------------------------------------------------------------------------------------

async function load() {
  data = await api('/api/overview');
  $('#who').textContent = data.you ? '· ' + data.you + ' · ' + data.requests.length + ' requests · ' + data.brokers + ' brokers' : '· start with ⚙ Setup';
  const counts = {};
  data.requests.forEach((r) => (counts[r.colour] = (counts[r.colour] || 0) + 1));
  fill($('#chips'), ...Object.keys(COLOURS).filter((c) => counts[c]).map((c) =>
    h('span', { class: 'chip ' + c + (filter === c ? ' on' : ''), onclick: () => { filter = filter === c ? '' : c; load(); } },
      h('span', { class: 'dot' }), ' ', h('b', {}, counts[c]), COLOURS[c])));
  draw();
}

function draw() {
  const q = $('#search').value.trim().toLowerCase();
  const pend = data.pending.filter((p) => !q || p.broker.toLowerCase().includes(q) || p.ref.includes(q));
  fill($('#review'), ...(pend.length ? [h('h3', {}, 'Replies to review (' + pend.length + ')'), ...pend.map((p) =>
    h('div', { class: 'row amber' + (current === 'held:' + p.id ? ' sel' : ''), onclick: () => openHeld(p.id) },
      h('span', { class: 'dot' }),
      h('div', {}, h('div', { class: 'name' }, p.broker), h('div', { class: 'sub' }, p.start)),
      h('div', { class: 'meta' }, h('span', { class: 'badge ' + (p.kind === 'unclear' ? 'amber' : 'green') }, p.kind), h('br'), p.at)))] : []));
  const rows = data.requests.filter((r) => (!filter || r.colour === filter) && (!q || r.broker.toLowerCase().includes(q) || r.ref.includes(q)));
  const shown = rows.slice(0, 400);
  fill($('#list'), h('h3', {}, (filter ? COLOURS[filter] : 'All requests') + ' (' + rows.length + ')'), ...shown.map((r) =>
    h('div', { class: 'row ' + r.colour + (current === 'req:' + r.ref ? ' sel' : ''), onclick: () => openRequest(r.ref) },
      h('span', { class: 'dot' }),
      h('div', {}, h('div', { class: 'name' }, r.broker), h('div', { class: 'sub' }, r.todo)),
      h('div', { class: 'meta' }, r.ref, h('br'), r.due ? 'due ' + r.due : r.sent))),
    rows.length > shown.length ? h('div', { class: 'dim note' }, (rows.length - shown.length) + ' more: search to narrow down') : null);
}

// --- a held reply: see it, see what accepting does, then accept / teach / move / dismiss ---------------------------

function previewBox(p) {
  if (!p) return null;
  if (p.error) return h('div', { class: 'box c red' }, h('b', {}, 'Upstream would refuse it: '), p.error);
  const colour = p.kind === 'unclear' ? 'amber' : 'green';
  return h('div', { class: 'box c ' + colour },
    h('div', {}, 'Reads as ', h('span', { class: 'badge ' + colour }, p.kind), ' ', h('span', { class: 'dim' }, p.meaning)),
    h('dl', { class: 'facts' },
      h('dt', {}, 'State'), h('dd', {}, p.before === p.after ? 'stays: ' + p.after : [p.before, h('span', { class: 'arrow' }, '→'), h('b', {}, p.after)]),
      p.set_aside.length ? [h('dt', {}, 'Sets aside'), h('dd', {}, p.set_aside.join(', ') + ' (waiting to go, now out of date)')] : null,
      p.new_email ? [h('dt', {}, 'New address'), h('dd', {}, p.new_email)] : null,
      h('dt', {}, 'Writes'), h('dd', {}, p.answer ? p.answer.kind.replace('_', ' ') + ' letter to ' + p.answer.to : 'nothing to send')),
    p.answer ? h('details', {}, h('summary', {}, 'The letter it writes: ' + p.answer.subject), h('pre', { class: 'text' }, p.answer.body)) : null);
}

async function openHeld(id) {
  current = 'held:' + id; draw();
  const { item, preview } = await api('/api/held/' + id).catch((e) => (toast(e.message, true), load(), {}));
  if (!item) return;
  const reply = h('pre', { class: 'text reply', title: 'Select words here to teach them' }, item.text);
  const kind = h('select', {}, h('option', { value: '' }, 'it really means…'),
    ...Object.entries(data.kinds).map(([k, v]) => h('option', { value: k, title: v }, k.replace('_', ' ') + ' · ' + v.split('.')[0])));
  const phrase = h('input', { placeholder: 'optional: select 2-12 words above, so such replies read right next time' });
  const verdict = h('div', {});
  const teachBtn = h('button', { class: 'ok' }, 'Accept as "…"');
  let checked = null;  // the inputs the result on screen was checked for
  const job = () => JSON.stringify([kind.value, phrase.value]);
  const label = () => (phrase.value.trim() ? 'Teach & accept' : 'Accept as "' + (kind.value || '…') + '"');
  const teachBox = h('div', { class: 'box', hidden: true },
    h('b', {}, 'It misread this reply'), h('p', { class: 'dim note' }, 'Pick what it really means. Add the words that say so and the rule reads such replies by itself; ' +
      'leave them empty to accept just this reply that way, teaching nothing. You see the result first.'),
    h('div', { class: 'teach' }, h('div', {}, h('label', {}, 'Meaning'), kind), h('div', {}, h('label', {}, 'Words from the reply'), phrase),
      h('button', { onclick: (e) => busy(e.target, check) }, 'Check')),
    verdict, h('div', { class: 'actions' }, teachBtn));
  reply.addEventListener('mouseup', () => {
    const s = String(window.getSelection()).replace(/\s+/g, ' ').trim().toLowerCase();
    if (s) { phrase.value = s; teachBox.hidden = false; checked = null; teachBtn.textContent = label(); }
  });
  [kind, phrase].forEach((el) => el.addEventListener('input', () => { checked = null; teachBtn.textContent = label(); }));

  async function check() {
    if (!kind.value) throw new Error('Pick what the reply really means first.');
    const out = await api('/api/held/' + id + '/check', { kind: kind.value, phrase: phrase.value });
    const c = out.check;
    if (!c) {
      fill(verdict, h('div', { class: 'note good' }, 'Read as "' + kind.value + '" this once. Nothing is taught.'), previewBox(out.preview));
      checked = out.preview.error ? 'blocked' : job();
      return;
    }
    fill(verdict, 
      c.works ? h('div', { class: 'note good' }, '✔ With this rule it reads as "' + c.reads_as + '".')
        : h('div', { class: 'note bad' }, '✘ It would still read as "' + c.reads_as + '". ',
          c.beaten_by ? 'Your earlier rule ' + c.beaten_by[0] + ': "' + c.beaten_by[1] + '" matches first. Pick other words, re-teach that phrase, or empty the words to accept just this reply as "' + kind.value + '".'
            : c.phrase_found ? '' : 'Those words are not in the reply as the tool reads it (your own quoted letter and filler words are taken out). Copy them exactly.'),
      c.others.length ? h('div', { class: 'note warn' }, 'It also changes ' + c.others.length + ' other held reply(s): ' + c.others.map((o) => o.broker + ' ' + o.old + ' → ' + o.new).join('; ')) : null,
      previewBox(out.preview));
    checked = c.works ? job() : 'blocked';
  }
  teachBtn.onclick = () => busy(teachBtn, async () => {
    if (checked === 'blocked') return toast('It can\'t be done as it stands: see the red note above.', true);
    if (checked !== job()) {
      await check();
      if (checked === job()) teachBtn.textContent = phrase.value.trim() ? '✔ Yes: teach "' + kind.value + '" and accept' : '✔ Yes: accept as "' + kind.value + '"';
      return;
    }
    const out = await api('/api/held/' + id + '/teach', { kind: kind.value, phrase: phrase.value });
    done(out.result, item.ref);
  });

  async function done(result, ref) {
    await load();
    openRequest(ref, { text: '✔ Done. ' + result.broker + ': ' + result.meaning });
  }
  fill($('#pane'), 
    h('div', { class: 'head amber' }, h('h2', {}, item.broker), h('span', { class: 'dim' }, item.ref + ' · got ' + item.at),
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); openRequest(item.ref); } }, 'open request')),
    h('h3', {}, 'Their reply'), h('div', { class: 'box' }, reply),
    h('h3', {}, 'If you accept'), previewBox(preview),
    h('div', { class: 'actions' },
      h('button', { class: 'ok', disabled: !!preview.error, onclick: (e) => {
        if (preview.kind === 'unclear' && !arm(e.target, 'It only logs "unclear": click again to accept anyway')) return;
        busy(e.target, async () => done((await api('/api/held/' + id + '/accept', {})).result, item.ref));
      } }, '✔ Accept'),
      h('button', { class: 'warn', onclick: () => { teachBox.hidden = false; teachBox.scrollIntoView({ behavior: 'smooth' }); kind.focus({ preventScroll: true }); } }, '✎ It misread'),
      h('button', { onclick: () => ask('Which request is this reply about?', [{ name: 'ref', label: 'req-… reference', value: item.ref }], async (v) => {
        await api('/api/held/' + id + '/move', v); await load(); openHeld(id);
      }) }, '↔ Other request'),
      h('button', { class: 'bad', onclick: (e) => {
        if (!arm(e.target, 'Click again: set aside, nothing is done with it')) return;
        busy(e.target, async () => { await api('/api/held/' + id + '/dismiss', {}); await load(); openRequest(item.ref, { text: '✔ Set aside. Its text stays in the history below.' }); });
      } }, '✖ Dismiss')),
    teachBox);
}

// --- a request: what it is, what happened, what you can do ----------------------------------------------------------

async function openRequest(ref, note) {
  current = 'req:' + ref; draw();
  const r = await api('/api/request/' + encodeURIComponent(ref)).catch((e) => toast(e.message, true));
  if (!r) return;
  const tool = (name, args, label, cls, sure) => h('button', { class: cls || '', title: sure || '', onclick: (e) => {
    if (sure && !arm(e.target, 'Click again: ' + sure)) return;
    busy(e.target, async () => {
      const result = (await api('/api/tool/' + name, args)).result;
      await load(); openRequest(ref, { text: '✔ ' + label, result });
    });
  } }, label);
  const acts = [
    ...r.held.map((id) => h('button', { class: 'primary', onclick: () => openHeld(id) }, 'Review held reply')),
    r.form ? h('a', { class: 'button', href: r.form, target: '_blank', rel: 'noopener noreferrer' }, 'Open their form ↗') : null,
    ['form', 'id_wall'].includes(r.raw_state) ? tool('fdb_check_form', { ref }, 'Check the form', '') : null,
    r.raw_state === 'id_wall' ? tool('fdb_form_demands_id', { ref }, 'Carry on without ID', 'warn') : null,
    r.raw_state === 'form' ? tool('fdb_mark_sent', { refs: ref }, 'I filled in the form', 'ok', 'record the form as submitted (deadline starts now)') : null,
    r.raw_state === 'draft' ? tool('fdb_mark_sent', { refs: ref }, 'I sent the letter myself', 'ok', 'record it as sent (deadline starts now)') : null,
    ...r.mail.map((m) => tool('fdb_mark_sent', { refs: ref + ':' + m.label }, 'I sent "' + m.label + '"', 'ok', 'record it as sent')),
    r.raw_state === 'draft' || r.mail.length ? tool('fdb_skip_brokers', { text: ref }, 'Set aside what waits', 'bad', 'set aside, it will not be sent') : null,
    r.raw_state !== 'draft' ? h('button', { onclick: () => pasteDialog(ref) }, 'Paste a reply') : null,
    r.raw_state !== 'draft' ? h('button', { class: 'warn', onclick: () => { recat.hidden = false; recat.scrollIntoView({ behavior: 'smooth' }); } }, '↺ Recategorize') : null,
  ];
  const recat = recategorizePanel(r);
  fill($('#pane'), 
    h('div', { class: 'head ' + r.colour }, h('h2', {}, r.broker), h('span', { class: 'badge ' + r.colour }, r.todo), h('span', { class: 'dim' }, r.ref)),
    noteBox(note),
    h('dl', { class: 'facts' },
      h('dt', {}, 'State'), h('dd', {}, r.state), h('dt', {}, 'Law'), h('dd', {}, r.law),
      h('dt', {}, 'Via'), h('dd', {}, r.via + (r.email ? ' · ' + r.email : '')),
      r.website ? [h('dt', {}, 'Website'), h('dd', {}, h('a', { href: r.website, target: '_blank', rel: 'noopener noreferrer' }, r.website))] : null,
      h('dt', {}, 'Sent'), h('dd', {}, r.sent || '–'), h('dt', {}, 'Deadline'), h('dd', {}, r.due || '–'),
      h('dt', {}, 'Answered'), h('dd', {}, r.answers.join(', ') || '–')),
    h('div', { class: 'actions' }, ...acts),
    recat,
    r.mail.length ? [h('h3', {}, 'Waiting to go'), ...r.mail.map((m) => h('details', { class: 'box' }, h('summary', {}, m.label + ' · ' + m.subject), h('pre', { class: 'text' }, m.body)))] : null,
    r.kept.length ? [h('h3', {}, 'Their replies'), ...r.kept.map((k, i) => h('details', { class: 'box', open: i === 0 },
      h('summary', {}, k.at + ' · ' + k.kind), h('pre', { class: 'text' }, k.text)))] : null,
    h('h3', {}, 'History'), h('div', { class: 'log' }, ...r.log.map((l) => h('div', {}, l))),
    h('details', {}, h('summary', {}, 'Your letter: ' + r.letter.subject), h('pre', { class: 'text' }, r.letter.body)));
}

// --- recategorize: the tool got a request wrong; say what the reply really meant, see the result, then apply -----------

function recategorizePanel(r) {
  const last = r.kept.find((k) => !['stranger', 'unconfirmed', 'dismissed'].includes(k.kind) && !k.text.startsWith('(No reply text given'));
  const text = h('textarea', { placeholder: 'Their reply (paste it if it is not here). Empty = just set the category.' });
  text.value = last ? last.text : '';
  const kind = h('select', {}, h('option', { value: '' }, 'it really means…'),
    ...Object.entries(data.kinds).map(([k, v]) => h('option', { value: k, title: v }, k.replace('_', ' ') + ' · ' + v.split('.')[0])));
  const phrase = h('input', { placeholder: 'optional: words to teach, so the next such reply reads right (select them above)' });
  const result = h('div', {});
  const apply = h('button', { class: 'ok' }, 'Apply');
  let previewed = null;  // the inputs the preview on screen was made for: Apply acts only on what you saw
  const stale = () => { previewed = null; apply.textContent = 'Apply'; };
  [text, kind, phrase].forEach((el) => el.addEventListener('input', stale));
  text.addEventListener('mouseup', () => {
    const s = text.value.slice(text.selectionStart, text.selectionEnd).replace(/\s+/g, ' ').trim().toLowerCase();
    if (s) { phrase.value = s; stale(); }
  });
  const job = () => ({ kind: kind.value, text: text.value, phrase: phrase.value });
  async function check() {
    if (!kind.value) throw new Error('Pick what the reply really means first.');
    const out = await api('/api/request/' + encodeURIComponent(r.ref) + '/recategorize/preview', job());
    const c = out.check;
    fill(result, 
      c ? (c.works ? h('div', { class: 'note good' }, '✔ The words make such replies read as "' + c.reads_as + '" from now on.')
        : h('div', { class: 'note bad' }, '✘ Those words would not make it read as "' + kind.value + '" (reads as "' + c.reads_as + '"). ',
          c.beaten_by ? 'Your earlier rule ' + c.beaten_by[0] + ': "' + c.beaten_by[1] + '" matches first.' : c.phrase_found ? '' : 'They are not in the reply as the tool reads it.')) : null,
      c && c.others.length ? h('div', { class: 'note warn' }, 'They also change ' + c.others.length + ' held reply(s): ' + c.others.map((o) => o.broker + ' ' + o.old + ' → ' + o.new).join('; ')) : null,
      previewBox({ ...out.preview, before: out.preview.error ? '' : r.state }),
      out.preview.error || (c && !c.works) ? null : h('div', { class: 'note good' }, 'That is what it would do. Click the green button below to apply it.'));
    previewed = !out.preview.error && !(c && !c.works) ? JSON.stringify(job()) : 'blocked';
  }
  apply.onclick = () => busy(apply, async () => {
    const now = JSON.stringify(job());
    if (previewed === 'blocked') return toast('It can\'t be applied as it stands: see the red note above.', true);
    if (previewed !== now) {
      await check();  // throws on a problem; busy shows it
      if (previewed === now) apply.textContent = '✔ Yes: recategorize as "' + kind.value + '"';
      return;
    }
    const out = await api('/api/request/' + encodeURIComponent(r.ref) + '/recategorize', job());
    await load();
    openRequest(r.ref, { text: '✔ Recategorized as "' + kind.value + '". ' + out.result.meaning + (out.taught ? ' The words are taught too.' : '') });
  });
  return h('div', { class: 'box c amber', hidden: true },
    h('b', {}, 'Recategorize this request'),
    h('p', { class: 'dim note' }, 'The tool got it wrong. Say what their reply really means: the request is rolled back to waiting on them ' +
      '(unsent mail set aside; what went out stays recorded), then the tool acts on the reply as you say. You see the result first.'),
    text, h('div', { class: 'teach' }, h('div', {}, h('label', {}, 'Meaning'), kind), h('div', {}, h('label', {}, 'Teach words (optional)'), phrase),
      h('button', { onclick: (e) => busy(e.target, check) }, 'Preview')),
    result, h('div', { class: 'actions' }, apply));
}

// --- your taught rules: checked in order, first match wins ------------------------------------------------------------

async function showRules(done) {
  current = null; draw();
  const { rules, bundled, share } = await api('/api/rules');
  const bad = rules.filter((r) => r.problems.length).length;
  fill($('#pane'), 
    h('div', { class: 'head ' + (bad ? 'amber' : 'green') }, h('h2', {}, 'Your rules'), h('span', { class: 'dim' }, rules.length + ' taught by you, checked in this order before ' + bundled + ' shared ones; the first that matches wins')),
    done ? noteBox({ text: done }) : null,
    bad ? h('p', { class: 'note warn' }, bad + ' rule(s) need a look. To correct one, pick another meaning and click Re-teach: the same words are taught again and replace it.') : h('p', { class: 'note good' }, 'No conflicts.'),
    h('div', { class: 'box' }, ...rules.map((r, i) => {
      const pick = h('select', {}, ...Object.keys(data.kinds).map((k) => h('option', { value: k, selected: k === r.kind }, k.replace('_', ' '))));
      const go = h('button', { class: 'ok', hidden: true, onclick: (e) => busy(e.target, async () => {
        await api('/api/rules/reteach', { kind: pick.value, phrase: r.phrase }); await load(); showRules('✔ "' + r.phrase + '" is now taught as ' + pick.value + '.');
      }) }, '');
      pick.addEventListener('change', () => { go.hidden = pick.value === r.kind; go.textContent = 'Re-teach as ' + pick.value; });
      return h('div', { class: 'rule' + (r.problems.length ? ' amber' : '') }, h('span', { class: 'dim' }, i + 1), pick, h('code', {}, r.phrase),
        h('span', { class: 'note warn' }, r.problems.join('; ')), go);
    })),
    share.length ? [h('h3', {}, 'Share them'),
      h('p', { class: 'dim note' }, 'Nothing about you is in these lines. Posted as an issue on the original project, every copy of the tool learns them. ',
        h('a', { href: 'https://github.com/gary23w/f-ck_data_brokers/issues', target: '_blank', rel: 'noopener noreferrer' }, 'Open its issues ↗')),
      h('pre', { class: 'text box' }, share.join('\n'))] : null);
}

// --- setup: who you are; letters only ever carry what you enter here ---------------------------------------------------

async function showSetup(note) {
  current = null; draw();
  const { profile, places } = await api('/api/profile');
  const field = (name, label, hint, type) => {
    const input = h('input', { name, type: type || 'text', value: profile[name] || '', autocomplete: 'off' });
    return { name, input, el: h('div', {}, h('label', {}, label), input, hint ? h('div', { class: 'dim note' }, hint) : null) };
  };
  const fields = [
    field('name', 'Full legal name *', 'As you use it. Brokers match on it.'),
    field('email', 'Email *', 'Your own address: letters go from it and brokers reply to it. A separate address just for this keeps their mail out of your real inbox.', 'email'),
    field('email2', 'Second email (optional)', 'Another address brokers may hold on you.', 'email'),
    field('city', 'City (optional)'), field('region', 'County / state / province (optional)'), field('country', 'Country (optional)')];
  const place = h('select', { name: 'place' }, h('option', { value: '' }, 'where you live…'),
    ...Object.entries(places).map(([k, v]) => h('option', { value: k, selected: k === profile.place }, v)));
  const save = h('button', { class: 'primary', onclick: (e) => busy(e.target, async () => {
    const args = Object.fromEntries(fields.map((f) => [f.name, f.input.value]));
    const result = (await api('/api/tool/fdb_setup', { ...args, place: place.value })).result;
    await load(); showSetup({ text: '✔ Saved. Unsent letters now carry these details.', result });
  }) }, 'Save');
  fill($('#pane'),
    h('div', { class: 'head ' + (profile.name ? 'green' : 'amber') }, h('h2', {}, 'Setup'), h('span', { class: 'dim' }, profile.name ? 'your details' : 'start here: tell it who you are')),
    noteBox(note),
    h('p', { class: 'dim note' }, 'Letters only ever carry what you enter here. It stays on this computer, in the tool\'s own folder. ' +
      'Where you live decides which law your letters cite.'),
    h('div', { class: 'box form' }, ...fields.slice(0, 3).map((f) => f.el),
      h('div', {}, h('label', {}, 'Where you live *'), place, h('div', { class: 'dim note' }, 'Decides the law your letters use.')),
      ...fields.slice(3).map((f) => f.el), h('div', { class: 'actions' }, save)),
    profile.name ? null : h('p', { class: 'note' }, 'Next: ⟳ Broker list (download it), then ✉ Write letters.'));
}

// --- brokers: who is on the list, who you skip, add one by hand -------------------------------------------------------

async function skipButton(name, undo) {
  return h('button', { class: undo ? '' : 'bad', onclick: async (e) => {
    const b = e.target;
    if (!b.dataset.armed) {
      const n = (await api('/api/tool/fdb_find_brokers', { text: name }).catch((x) => (toast(x.message, true), null)))?.result.matching;
      if (n == null) return;
      return arm(b, 'Click again: ' + (undo ? 'write to ' : 'never write to ') + n + ' broker(s) whose name contains "' + name + '"');
    }
    arm(b);
    busy(b, async () => { const result = (await api('/api/tool/fdb_skip_brokers', { text: name, undo: undo ? 'yes' : '' })).result; await load(); showBrokers($('#broker-q')?.value || name, { text: '✔ ' + (undo ? 'Back on the list' : 'Skipped'), result }); });
  } }, undo ? 'Unskip' : 'Skip');
}

async function showBrokers(q, note) {
  current = null; draw();
  const query = h('input', { id: 'broker-q', type: 'search', placeholder: 'part of a broker name (empty = first 50)', value: q || '' });
  const list = h('div', {});
  const search = async () => {
    const { result } = await api('/api/tool/fdb_find_brokers', { text: query.value });
    const t = h('table', { class: 'grid' }, h('tr', {}, ...['Broker', 'Email', 'Status', ''].map((c) => h('th', {}, c))));
    for (const b of result.brokers) {
      const site = b.website && /^https?:\/\//i.test(b.website) ? b.website : b.website ? 'https://' + b.website : '';
      t.append(h('tr', {}, h('td', {}, site ? h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, b.name) : b.name),
        h('td', { class: 'dim' }, b.email || 'no email (form)'), h('td', {}, b.status), h('td', {}, await skipButton(b.name, b.status === 'skipped by you'))));
    }
    fill(list, h('div', { class: 'dim note' }, result.matching + ' match' + (result.matching > result.brokers.length ? ', first ' + result.brokers.length + ' shown' : '')), t);
  };
  query.addEventListener('keydown', (e) => e.key === 'Enter' && busy(null, search));
  const add = ['name', 'email', 'website'].map((n) => h('input', { name: n, placeholder: { name: 'Broker name *', email: 'Privacy email from their own site *', website: 'Website' }[n] }));
  fill($('#pane'),
    h('div', { class: 'head blue' }, h('h2', {}, 'Brokers'), h('span', { class: 'dim' }, data.brokers + ' on your list')),
    noteBox(note),
    h('div', { class: 'teach' }, h('div', {}, h('label', {}, 'Search'), query), h('div', {}), h('button', { class: 'primary', onclick: (e) => busy(e.target, search) }, 'Search')),
    list,
    h('h3', {}, 'Add a broker by hand'),
    h('div', { class: 'box form' }, ...add, h('div', { class: 'dim note' }, 'Only use a privacy address published on the broker\'s own website.'),
      h('div', { class: 'actions' }, h('button', { onclick: (e) => busy(e.target, async () => {
        const result = (await api('/api/tool/fdb_add_broker', Object.fromEntries(add.map((i) => [i.name, i.value])))).result;
        await load(); showBrokers(add[0].value, { text: '✔ Added. ✉ Write letters with that name to write to it.', result });
      }) }, 'Add'))));
  await busy(null, search);
}

// --- extras: free official steps for where you live; big tech's own privacy pages ------------------------------------

async function showExtras() {
  current = null; draw();
  const q = h('input', { type: 'search', placeholder: 'company name (empty = all)' });
  const apps = h('div', {});
  const find = async () => fill(apps, render((await api('/api/tool/fdb_apps', { text: q.value })).result.platforms));
  q.addEventListener('keydown', (e) => e.key === 'Enter' && busy(null, find));
  const more = (await api('/api/tool/fdb_more', {}).catch((e) => ({ result: { steps: [e.message] } }))).result.steps;
  fill($('#pane'),
    h('div', { class: 'head blue' }, h('h2', {}, 'Extras')),
    h('h3', {}, 'Free official steps for where you live'),
    h('div', { class: 'box result' }, more.length ? render(more) : h('span', { class: 'dim' }, 'Nothing checked for where you live yet.')),
    h('h3', {}, 'Social media, shops and big tech'),
    h('p', { class: 'dim note' }, 'Never written to unless you name one: ✉ Write letters with its name. That letter leaves your account alone.'),
    h('div', { class: 'teach' }, h('div', {}, q), h('div', {}), h('button', { onclick: (e) => busy(e.target, find) }, 'Show')),
    apps);
}

// --- dialogs and results --------------------------------------------------------------------------------------------

function ask(title, fields, then) {
  const inputs = fields.map((f) => f.type === 'textarea' ? h('textarea', { name: f.name, placeholder: f.placeholder || '' })
    : h('input', { name: f.name, type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || '', autocomplete: f.type === 'password' ? 'off' : null }));
  const go = h('button', { class: 'primary', value: 'go' }, 'Go');
  fill($('#dialog-form'), h('h3', {}, title), ...fields.map((f, i) => [f.label ? h('label', {}, f.label) : null, inputs[i], f.hint ? h('div', { class: 'dim note' }, f.hint) : null]),
    h('div', { class: 'buttons' }, h('button', { value: 'cancel', formnovalidate: true }, 'Cancel'), go));
  const dlg = $('#dialog');
  dlg.onclose = () => {
    if (dlg.returnValue !== 'go') return;
    const values = Object.fromEntries(inputs.map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
    inputs.forEach((el) => { if (el.type === 'password') el.value = ''; });
    busy(null, () => then(values));
  };
  dlg.returnValue = '';
  dlg.showModal();
  (inputs[0] || go).focus();
}

const PASSWORD = () => data.inbox_password ? [{ name: 'password', label: 'App password for your mailbox', type: 'password', hint: 'Used for this run only, never saved.' }] : [];

function pasteDialog(ref) {
  ask('Paste a broker\'s reply', [{ name: 'ref', label: 'Request (Enter = find it in the reply)', value: ref || '', placeholder: 'req-…' },
    { name: 'text', label: 'Their reply', type: 'textarea' }], async (v) => {
    const { id } = await api('/api/paste', v); await load(); openHeld(id);
  });
}

function render(v) {
  if (Array.isArray(v)) return v.length ? h('ul', {}, ...v.map((x) => h('li', {}, render(x)))) : h('span', { class: 'dim' }, 'nothing');
  if (v && typeof v === 'object') return h('dl', {}, ...Object.entries(v).map(([k, x]) => [h('dt', {}, k.replace(/_/g, ' ')), h('dd', {}, render(x))]));
  return document.createTextNode(String(v));
}

function show(title, result) {
  fill($('#pane'), h('div', { class: 'head blue' }, h('h2', {}, title)), h('div', { class: 'box result' }, render(result)));
}

const ACTIONS = {
  inbox: () => ask('Fetch new replies', PASSWORD(), async (v) => {
    const out = (await api('/api/inbox', v)).result;
    toast(out.new_replies + ' new reply(s), held for your review.'); show('Inbox', out); load();
  }),
  routine: () => ask('Whole routine', [{ name: 'limit', label: 'New letters this run', value: '20' }, ...PASSWORD()], async (v) => {
    show('Routine', (await api('/api/inbox', { ...v, routine: true })).result); load();
  }),
  paste: () => pasteDialog(''),
  letters: () => ask('Write deletion letters', [{ name: 'limit', label: 'How many', value: '20' }, { name: 'match', label: 'Only brokers whose name contains (empty = all)' }], async (v) => {
    show('Letters written', (await api('/api/tool/fdb_write_letters', v)).result); load();
  }),
  send: () => ask('Send everything waiting', [{ name: 'limit', label: 'At most', value: '20' }, ...PASSWORD()], async (v) => {
    show('Sent', (await api('/api/tool/fdb_send', v)).result); load();
  }),
  chase: async (b) => busy(b, async () => { show('Chase', (await api('/api/tool/fdb_chase', {})).result); load(); }),
  forms: () => ask('Brokers that want their form', [{ name: 'limit', label: 'How many', value: '10' }, { name: 'match', label: 'Only brokers whose name contains (empty = all)' }], async (v) => {
    show('Forms', (await api('/api/tool/fdb_forms', v)).result); load();
  }),
  rules: () => showRules(),
  setup: () => showSetup(),
  brokerlist: () => showBrokers(''),
  extras: () => showExtras(),
  brokers: async (b) => busy(b, async () => { show('Broker list', (await api('/api/tool/fdb_import_brokers', {})).result); load(); }),
};

document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => ACTIONS[b.dataset.act](b)));
$('#search').addEventListener('input', draw);
load().then(() => { if (!data.you) showSetup(); }).catch((e) => toast(e.message, true));
