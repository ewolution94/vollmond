// What Folio's browser-test runner needs to know about Vollmond (folio/e2e/README.md). From development/:
//   node folio/e2e/run.mjs vollmond           [--grep words] [--browser webkit]
// Local only, never in CI. The rules, the rooms and the bots are tested in tests/*.mjs; here is what only
// shows in a browser.
import assert from 'node:assert/strict';

const json = { 'content-type': 'application/json' };
const api = async (base, path, body, token) => {
  const r = await fetch(`${base}/api/rooms${path}`, { method: 'POST', headers: { ...json, ...(token ? { 'x-vollmond-token': token } : {}) }, body: JSON.stringify(body ?? {}) });
  const answer = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${answer?.error}`);
  return answer;
};
/** A village made on the server; Anna, the first, hosts. */
async function table(base, { people = ['Anna'], start = false, settings } = {}) {
  const host = await api(base, '', { name: people[0], avatar: { field: 2, charge: 3 } });
  const seats = [host];
  const act = (action, body, seat = host) => api(base, `/${host.code}/${action}`, body, seat.token);
  for (const [i, name] of people.slice(1).entries()) seats.push(await api(base, `/${host.code}/join`, { name, avatar: { field: i, charge: i + 4 } }));
  if (settings) await act('settings', settings);
  if (start) await act('start');
  return { code: host.code, seats, act };
}
/** Everyone's own view, kept open: a seat without a page isn't waited for. */
async function sit(base, tb) {
  const views = [];
  await Promise.all(
    tb.seats.map(async (seat, i) => {
      const r = await fetch(`${base}/api/rooms/${tb.code}/events?p=${encodeURIComponent(seat.player)}`);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      const read = async () => {
        const { done, value } = await reader.read();
        if (done) return false;
        text += value;
        for (let end; (end = text.indexOf('\n\n')) >= 0; text = text.slice(end + 2)) {
          const data = /^data: (\{.*"code".*)$/m.exec(text.slice(0, end));
          if (data) views[i] = JSON.parse(data[1]);
        }
        return true;
      };
      while (!views[i]) await read();
      void (async () => { while (await read()); })().catch(() => {});
    }),
  );
  return views;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The plainest answer to a question. */
function plain(prompt, me) {
  const o = (prompt.options ?? []).filter((id) => id !== me);
  switch (prompt.kind) {
    case 'ready': return { kind: 'ready' };
    case 'hurry': return null;
    case 'cupid': case 'swap': return { kind: 'pair', a: o[0], b: o[1] };
    case 'piper': return { kind: 'charm', a: o[0], b: o[1] ?? null };
    case 'thief': return { kind: 'take', index: prompt.must ? 0 : null };
    case 'witch': return { kind: 'witch', heal: false, poison: null };
    case 'girl': return { kind: 'peek', peek: false };
    case 'lone': case 'drink': return { kind: 'center', index: 0 };
    default: return { kind: 'pick', target: o[0] };
  }
}
/** Everyone answers plainly, and the host moves things on, until `stop` says so. */
async function playUntil(tb, views, stop) {
  for (let i = 0; i < 400; i++) {
    if (stop(views)) return;
    const phase = views[0].game?.phase;
    for (const [k, v] of views.entries()) {
      const me = v.game?.me;
      if (me?.prompt && !me.act) {
        const move = plain(me.prompt, me.id);
        if (move) await tb.act('move', move, tb.seats[k]).catch(() => {});
      }
    }
    if (['dawn', 'verdict', 'debate'].includes(phase)) await tb.act('control', { command: 'next' }).catch(() => {});
    await wait(60);
  }
  throw new Error(`never got there: ${views[0].game?.phase}`);
}
/** What a page keeps to come back to its seat. */
const seatOf = (seat) => ({ [`vollmond:seat:${seat.code}`]: JSON.stringify({ player: seat.player, token: seat.token, at: Date.now() }) });
const PEOPLE = ['Anna', 'Ben', 'Cem', 'Dora', 'Emil', 'Frida'];
const DECK = { werewolf: 2, seer: 1, witch: 1, villager: 2 };
/** The seat that holds a card. */
const who = (views, role) => views.findIndex((v) => v.game.me?.role === role);
const asked = (kind) => (views) => views.some((v) => v.game?.me?.prompt?.kind === kind && !v.game.me.act);
async function game(t, { until = null, ...more } = {}) {
  const tb = await table(t.base, { people: PEOPLE, start: true, ...more, settings: { deck: DECK, ...more.settings } });
  const views = await sit(t.base, tb);
  if (until) await playUntil(tb, views, until);
  return { tb, views };
}
const kept = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
/** A page of someone with a seat, in its village. */
async function at(t, tb, i = 0, options = {}) {
  const page = await t.page({ storage: seatOf(tb.seats[i]), ...options });
  await page.goto(`${options.base ?? t.base}/${tb.code}`);
  return page;
}
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const NAME = { 'vollmond:name': 'Anna', 'vollmond:arms': { field: 2, charge: 3 } };
const settings = (page) => page.locator('ewo-settings-button button').first();
/** Two taps on the same spot, as a finger does by accident on a phone. */
const tapTwice = async (page, locator) => { const b = await locator.boundingBox(); await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2, { delay: 30 }); };
const ACTION = '.play .action';

export default {
  seed: { ...NAME },
  async setup({ base }) {
    const people = ['Anna', 'Benedikt der Gro', 'Christiane-Marie', 'Wilhelmine Weiß', 'Ben', 'Cem', 'Dora', 'Emil'];
    const deck = { werewolf: 2, seer: 1, witch: 1, cupid: 1, girl: 1, villager: 2 };
    const make = (settings, start = true, names = people) => table(base, { people: names, start, settings });
    const all = Object.fromEntries(await Promise.all(Object.entries({
      lobby: make({ deck }, false), empty: make(null, false, ['Anna']), deal: make({ deck }), wolf: make({ deck }), witch: make({ deck }), vote: make({ deck, captain: true }), held: make({ deck, where: 'table' }),
      one: make({ mode: 'onenight' }), end: make({ deck }), oneend: make({ mode: 'onenight' }), square: make({ deck }, false), screen: make({ deck }), over: make({ deck }),
    }).map(async ([k, tb]) => [k, await tb])));
    const views = Object.fromEntries(await Promise.all(Object.entries(all).map(async ([k, tb]) => [k, await sit(base, tb)])));
    const until = (k, stop) => playUntil(all[k], views[k], stop);
    await Promise.all([
      until('wolf', asked('wolf')), until('witch', asked('witch')), until('vote', asked('vote')), until('held', asked('seer')), until('one', (v) => v.some((x) => ['look', 'rob', 'swap'].includes(x.game.me?.prompt?.kind))),
      until('end', (v) => v[0].game.phase === 'end'), until('oneend', (v) => v[0].game.phase === 'end'), until('screen', asked('vote')), until('over', (v) => v[0].game.phase === 'end'),
    ]);
    const seat = { lobby: 0, deal: 0, wolf: who(views.wolf, 'werewolf'), witch: who(views.witch, 'witch'), vote: views.vote.findIndex((v) => v.game.me.prompt?.kind === 'vote'), held: who(views.held, 'seer'), one: ['look', 'swap', 'rob'].map((k) => views.one.findIndex((x) => x.game.me?.prompt?.kind === k)).find((i) => i >= 0), end: 0, oneend: 0 };
    for (const [k, i] of Object.entries(seat)) Object.assign(this.seed, seatOf(all[k].seats[i]));
    await all.wolf.act('move', { kind: 'chat', text: 'Lasst uns zuerst den Wirt am Marktplatz nehmen' }, all.wolf.seats[seat.wolf]);
    // The clock stands still, so every page shows the same moment however long the checks take.
    for (const k of ['deal', 'wolf', 'witch', 'vote', 'held', 'one', 'screen']) await all[k].act('control', { command: 'pause' });
    return all;
  },
  align: ['.bar', 'main'],
  pages: [
    { name: 'home', path: '/', ready: '.home h1' },
    { name: 'join', path: (d) => `/${d.empty.code}`, ready: '.join h1', offline: false },
    { name: 'lobby', path: (d) => `/${d.lobby.code}`, ready: '.lobby .person', offline: false },
    { name: 'the deal', path: (d) => `/${d.deal.code}`, ready: ACTION, offline: false },
    { name: 'a wolf’s night', path: (d) => `/${d.wolf.code}`, ready: '.action .names', offline: false },
    { name: 'the witch', path: (d) => `/${d.witch.code}`, ready: '.action .victim', offline: false },
    { name: 'the vote', path: (d) => `/${d.vote.code}`, ready: '.action .names', offline: false },
    { name: 'at a table', path: (d) => `/${d.held.code}`, ready: '.action .names', offline: false },
    { name: 'one night', path: (d) => `/${d.one.code}`, ready: '.action .names', offline: false },
    { name: 'the end', path: (d) => `/${d.end.code}`, ready: '.end .cards', offline: false },
    { name: 'the end of one night', path: (d) => `/${d.oneend.code}`, ready: '.end .middle', offline: false },
    { name: 'the big screen, waiting', align: 'a big screen, read from across the room', path: (d) => `/${d.square.code}/screen`, ready: '.screen .people li', offline: false },
    { name: 'the big screen', align: 'a big screen, read from across the room', path: (d) => `/${d.screen.code}/screen`, ready: '.screen .village', offline: false },
    { name: 'the big screen, the end', align: 'a big screen, read from across the room', path: (d) => `/${d.over.code}/screen`, ready: '.screen .end', offline: false },
  ],
  storage: [{ key: 'vollmond:arms', value: { field: 5, charge: 9 }, id: () => 'the arms' }],
  sheets: [
    { name: 'settings', opener: settings },
    { name: 'your arms', opener: (page) => page.locator('button.arms') },
    { name: 'your arms in the lobby', page: 'lobby', opener: (page) => page.locator('.person button.own') },
    { name: 'settings in the game', page: 'the vote', opener: settings },
  ],
  // The big screen is made for 1280 × 720 to 1920 × 1080: a projector, or a window shared in a call.
  // The display face stands taller than its lines (line-height 1), so its boxes overlap where its ink doesn't; the
  // Captain's crown stands on the arms, close under the seat above on the narrowest phone.
  layoutSkip: ['.screen *', '.display', '.crown'],
  skip: { 'blocked storage': 'a seat lives in the storage, so rooms ask for a name again; own test below' },
  tests: {
    'a new question comes below the bar, also while the bar has the focus': async (t) => {
      const { tb, views } = await game(t);
      const page = await at(t, tb, who(views, 'werewolf'), PHONE);
      await page.locator('.play .side').waitFor();
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await settings(page).focus();
      await playUntil(tb, views, asked('wolf'));
      await page.waitForTimeout(900);
      const [top, bar] = await page.evaluate(() => [document.querySelector('.play .side').getBoundingClientRect().top, document.querySelector('header.bar').getBoundingClientRect().bottom]);
      assert.equal(await page.evaluate(() => !!document.querySelector('header.bar:focus-within')), true);
      assert.ok(top >= bar && top < 844 * 0.6, `the question starts at ${Math.round(top)}, the bar ends at ${Math.round(bar)}`);
    },
    'at a table, the card closes with the key, the focus and the window': async (t) => {
      const { tb } = await game(t, { settings: { where: 'table' } });
      const page = await at(t, tb, 0);
      const card = page.locator('.mine .card');
      await card.waitFor();
      const open = () => card.evaluate((c) => !c.classList.contains('flipped'));
      assert.equal(await open(), false);
      await card.focus();
      await page.keyboard.down('Enter');
      await page.waitForTimeout(100);
      assert.equal(await open(), true);
      await page.keyboard.down('Enter'); // the key repeats
      await page.waitForTimeout(100);
      assert.equal(await open(), true, 'it flickered');
      await page.keyboard.up('Enter');
      await page.waitForTimeout(100);
      assert.equal(await open(), false, 'it stayed open');
      await page.keyboard.down('Enter');
      await page.waitForTimeout(100);
      await page.evaluate(() => dispatchEvent(new Event('blur')));
      await page.waitForTimeout(100);
      assert.equal(await open(), false, 'open behind another window');
      await page.keyboard.up('Enter');
      const b = await card.boundingBox();
      await page.mouse.move(b.x + 40, b.y + 60);
      await page.mouse.down();
      await page.waitForTimeout(150);
      assert.equal(await open(), true);
      await page.mouse.up();
      await page.waitForTimeout(100);
      assert.equal(await open(), false);
    },
    'a vote changed on a slow connection: the last tap counts': async (t) => {
      const { tb, views } = await game(t, { until: asked('vote') });
      const i = views.findIndex((v) => v.game.me.prompt?.kind === 'vote');
      const page = await at(t, tb, i);
      const names = page.locator('.action .names .name');
      await names.nth(1).waitFor();
      let n = 0;
      await page.route('**/move', async (route) => { if (++n === 1) await wait(900); await route.continue(); });
      const options = views[i].game.me.prompt.options;
      await names.nth(0).click();
      await page.waitForTimeout(150);
      await names.nth(1).click();
      await t.until(() => views[i].game.me.act?.target === options[1], 'the second pick');
      await page.waitForTimeout(1200);
      assert.equal(views[i].game.me.act?.target, options[1]);
      await t.until(async () => (await names.nth(1).getAttribute('class')).includes('on'), 'the pick on the page');
    },
    'a double tap on Skip skips one phase': async (t) => {
      const { tb, views } = await game(t, { settings: { captain: false }, until: (v) => v[0].game.phase === 'dawn' });
      const page = await at(t, tb, 0, PHONE);
      const skip = page.locator('.host .btn').last();
      await skip.waitFor();
      await skip.click();
      await t.until(() => views[0].game.phase !== 'dawn', 'the next phase');
      assert.equal(views[0].game.phase, 'debate');
      await page.waitForTimeout(80);
      await page.locator('.host .btn').last().click();
      await page.waitForTimeout(400);
      assert.equal(views[0].game.phase, 'debate');
      await page.waitForTimeout(400);
      await page.locator('.host .btn').last().click();
      await t.until(() => views[0].game.phase !== 'debate', 'a tap later on');
    },
    'a double tap on Pause leaves it paused': async (t) => {
      const { tb, views } = await game(t, { until: asked('wolf') });
      const page = await at(t, tb, 0);
      const pause = page.locator('.host .btn').first();
      await pause.waitFor();
      const b = await pause.boundingBox();
      await page.mouse.click(b.x + 20, b.y + 10);
      await t.until(() => views[0].game.paused !== null, 'paused');
      await page.waitForTimeout(120);
      await page.mouse.click(b.x + 20, b.y + 10);
      await page.waitForTimeout(500);
      assert.notEqual(views[0].game.paused, null);
    },
    'a tap meant for the page doesn’t close the big moment that just came': async (t) => {
      const { tb, views } = await game(t, { until: (v) => v[0].game.phase === 'debate' });
      const page = await at(t, tb, views.findIndex((v, i) => i && v.game.me.alive));
      await page.locator('.action .btn').first().waitFor();
      await tb.act('control', { command: 'next' });
      await playUntil(tb, views, (v) => v[0].game.phase === 'verdict');
      const moment = page.locator('.moment');
      await moment.waitFor();
      await page.mouse.click(300, 400);
      await page.waitForTimeout(150);
      assert.ok(await moment.isVisible(), 'closed at once');
      await page.waitForTimeout(700);
      await page.mouse.click(300, 400);
      await moment.waitFor({ state: 'detached' });
    },
    'whispers: what you type while one is on its way stays, and one that failed comes back': async (t) => {
      const { tb, views } = await game(t, { until: asked('wolf') });
      const page = await at(t, tb, who(views, 'werewolf'));
      const field = page.locator('.say input');
      await field.waitFor();
      let fail = false;
      await page.route('**/move', async (route) => { await wait(500); return fail ? route.abort() : route.continue(); });
      t.quiet(/Failed to load|move/);
      await field.fill('Take the innkeeper');
      await field.press('Enter');
      await field.pressSequentially('or the smith');
      await page.locator('.chat li').first().waitFor();
      await page.waitForTimeout(300);
      assert.equal(await field.inputValue(), 'or the smith');
      fail = true;
      await field.press('Enter');
      await t.until(async () => (await field.inputValue()) === 'or the smith', 'the whisper back in the field');
      assert.equal(views[who(views, 'werewolf')].game.me.chat.length, 1);
    },
    'a setting changed right before the start is in the game': async (t) => {
      const tb = await table(t.base, { people: PEOPLE });
      const views = await sit(t.base, tb);
      const page = await at(t, tb, 0);
      await page.locator('.lobby .go .btn.primary').waitFor();
      await page.route('**/settings', async (route) => { await wait(700); await route.continue(); });
      const before = views[0].settings.captain;
      const start = page.locator('.lobby .go .btn.primary');
      const row = page.locator('ewo-switch').filter({ hasText: 'Captain' }).first();
      await row.evaluate((e) => e.click());
      const b = await start.boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await t.until(() => views[0].phase === 'game', 'the game');
      assert.equal(views[0].settings.captain, !before);
    },
    'removed from the village: back to the name form': async (t) => {
      const tb = await table(t.base, { people: PEOPLE });
      const page = await at(t, tb, 1);
      await page.locator('.lobby .person').first().waitFor();
      const id = (await sit(t.base, { ...tb, seats: [tb.seats[1]] }))[0].me;
      await tb.act('kick', { player: id });
      await page.locator('.join h1').waitFor();
      await page.locator('.join .btn.primary').click();
      await page.locator('.lobby .person').nth(5).waitFor();
    },
    'a double tap on “Remove” removes one person': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem', 'Dora'] });
      const views = await sit(t.base, tb);
      const page = await at(t, tb, 0, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const kick = page.locator('.lobby .person .kick').first();
      await kick.waitFor();
      await kick.scrollIntoViewIfNeeded();
      const b = await kick.boundingBox();
      const tap = () => page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await tap();
      await page.waitForTimeout(250);
      await tap();
      await page.waitForTimeout(500);
      assert.deepEqual(views[0].players.map((p) => p.name), ['Anna', 'Cem', 'Dora']);
      await page.waitForTimeout(300);
      await kick.click();
      await t.until(() => views[0].players.length === 2, 'the next one, later');
    },
    'a slow server doesn’t cost you your seat': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      let times = 0;
      await page.route('**/join', (route) => (++times <= 2 ? route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }) : route.continue()));
      t.quiet(/502/);
      await page.goto(`${t.base}/${tb.code}`);
      await page.locator(ACTION).waitFor({ timeout: 12_000 });
    },
    'Back while a village opens stays on the page before': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('.home h1').waitFor();
      await page.route('**/join', async (route) => { await wait(1500); await route.continue().catch(() => {}); });
      await page.locator('.input.code').fill(tb.code);
      await page.locator('.home .join .btn').click();
      await page.waitForTimeout(300);
      await page.goBack();
      await page.locator('.home h1').waitFor();
      await page.waitForTimeout(2600);
      assert.equal(new URL(page.url()).pathname, '/');
      assert.ok(await page.locator('.home h1').isVisible());
    },
    'Back, Forward and a reload in a village': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('.input.code').fill(tb.code);
      await page.locator('.home .join .btn').click();
      await page.locator(ACTION).waitFor();
      await page.goBack();
      await page.locator('.home h1').waitFor();
      await page.goForward();
      await page.locator(ACTION).waitFor();
      await page.reload();
      await page.locator(ACTION).waitFor();
    },
    'the connection drops and comes back': async (t) => {
      const { tb } = await game(t);
      const gate = await t.gate();
      t.quiet(/^console: Failed to load resource/); // the cut stream itself
      const page = await at(t, tb, 0, { base: gate.base });
      await page.locator(ACTION).waitFor();
      gate.cut();
      await page.locator('ewo-connection[state=reconnecting]').waitFor({ state: 'attached', timeout: 8000 });
      gate.restore();
      await page.locator('ewo-connection[state=online]').waitFor({ state: 'attached', timeout: 20_000 });
      assert.ok(await page.locator(ACTION).isVisible());
    },
    'a village with the storage blocked': async (t) => {
      const page = await t.page({ prefs: false });
      await page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, name, { get: () => { throw new DOMException('e2e', 'SecurityError'); } });
      });
      await page.goto(t.base);
      await page.locator('input[autocomplete=nickname]').fill('Anna');
      await page.locator('.home .btn.primary').click();
      await page.locator('.lobby .person').first().waitFor();
    },
    'the host leaves, the game goes on; the next host ends it': async (t) => {
      const { tb } = await game(t);
      const [anna, ben] = [await at(t, tb, 0, PHONE), await at(t, tb, 1)];
      await ben.locator(ACTION).waitFor();
      await anna.locator(ACTION).waitFor();
      await settings(anna).click();
      // "Yes, end it" comes up where "End the game" was: a double tap only asks.
      await anna.waitForTimeout(600);
      await tapTwice(anna, anna.locator('ewo-sheet[open] .game .pair button').first());
      await anna.waitForTimeout(700);
      await anna.getByRole('button', { name: 'Keep playing' }).click();
      await anna.locator('ewo-sheet[open]').getByRole('button', { name: /Leave/ }).first().click();
      await anna.waitForTimeout(600);
      await anna.locator('ewo-sheet[open] .btn.pink').click();
      await anna.locator('.home h1').waitFor();
      assert.equal(await kept(anna, `vollmond:seat:${tb.code}`), null);
      await settings(ben).click();
      await ben.locator('ewo-sheet[open]').getByRole('button', { name: /End/ }).first().click();
      await ben.waitForTimeout(600);
      await ben.locator('ewo-sheet[open] .btn.pink').click();
      await ben.locator('.end .cards').waitFor();
    },
    'a village that is gone says so': async (t) => {
      const page = await t.page({ storage: seatOf({ code: 'BCDF', player: 'x', token: 'y' }) });
      t.quiet(/404/);
      await page.goto(`${t.base}/BCDF`);
      await page.locator('.join .btn').click();
      await page.locator('.home h1').waitFor();
    },
  },
};
