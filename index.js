// Peek Buddy: a little character that keeps you company while a reply is being made.
// No AI calls; it never touches the chat or the input.
import { STYLES, pickLine } from './lines.js';
import { buddyFor, assign, migrate } from './buddies.js';

const KEY = 'peekBuddy';
const MAX_IMAGE = 1.5 * 1024 * 1024;
const ctx = () => SillyTavern.getContext();

function settings() {
    const all = ctx().extensionSettings;
    all[KEY] ??= {};
    return migrate(all[KEY], STYLES['Jahil (Indo)']);
}

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

const bubble = el('div', { className: 'pb-bubble' });
const picture = el('img', { className: 'pb-picture', alt: '' });
const buddy = el('div', { className: 'pb-buddy' }, bubble, picture);
buddy.setAttribute('aria-live', 'off');

let waiting = false;
let rotate = null;
let leave = null;
let watch = null;
let last = '';
let current = null; // buddy being shown
let panel;
let editing = 0; // buddy being edited in the panel
let listOpen = false;

const character = () => {
    const c = ctx();
    if (!c.groupId) return c.characters[c.characterId];
    const message = [...c.chat].reverse().find((m) => !m.is_user && !m.is_system);
    return c.characters.find((x) => x.name === message?.name);
};

function pictureSource() {
    if (current.source === 'custom' && current.image) return current.image;
    const avatar = character()?.avatar;
    return avatar && avatar !== 'none' ? ctx().getThumbnailUrl('avatar', avatar) : '';
}

function say(kind) {
    if (!current) return;
    last = pickLine(current.lines[kind], character()?.name ?? 'Dia', last);
    bubble.textContent = last;
    bubble.hidden = !last;
}

function place() {
    const form = document.querySelector('#send_form');
    if (form) buddy.style.bottom = `${window.innerHeight - form.getBoundingClientRect().top - 4}px`;
}

function show(kind, buddyChoice) {
    clearTimeout(leave);
    current = buddyChoice ?? buddyFor(settings(), character()?.avatar);
    if (!current) {
        buddy.classList.remove('pb-in');
        return;
    }
    const source = pictureSource();
    picture.hidden = !source;
    if (source && picture.getAttribute('src') !== source) picture.src = source;
    buddy.classList.toggle('pb-round', !(current.source === 'custom' && current.image));
    buddy.style.setProperty('--pb-size', `${current.size}px`);
    say(kind);
    place();
    buddy.classList.add('pb-in');
}

function hideAfter(ms) {
    clearTimeout(leave);
    leave = setTimeout(() => buddy.classList.remove('pb-in'), ms);
}

function stopTimers() {
    clearInterval(rotate);
    clearInterval(watch);
}

function start() {
    if (!settings().enabled || !buddyFor(settings(), character()?.avatar)) return;
    stopTimers();
    waiting = true;
    show('waiting');
    rotate = setInterval(() => { say('waiting'); place(); }, 5000);
    // Safety net in case no "ended" event arrives.
    let idle = 0;
    watch = setInterval(() => {
        idle = document.body.dataset.generating ? 0 : idle + 1;
        if (idle >= 5) finish('fail');
    }, 1000);
}

function finish(kind) {
    if (!waiting) return;
    waiting = false;
    stopTimers();
    show(kind);
    hideAfter(2500);
}

const ignored = (type, dryRun) => dryRun || type === 'quiet' || type === 'impersonate';

function button(textContent, onClick) {
    const node = el('button', { type: 'button', className: 'menu_button', textContent });
    node.addEventListener('click', onClick);
    return node;
}

function check(label, checked, onChange) {
    const box = el('input', { type: 'checkbox', checked });
    box.addEventListener('change', () => onChange(box.checked));
    return el('label', { className: 'checkbox_label' }, box, el('span', { textContent: label }));
}

const save = () => ctx().saveSettingsDebounced();

function test() {
    if (waiting) return;
    show('waiting', settings().buddies[editing]);
    hideAfter(3000);
}

function renderPanel() {
    if (panel.hidden) return;
    const s = settings();
    editing = Math.min(editing, s.buddies.length - 1);
    const item = s.buddies[editing];
    const isGlobal = editing === 0;
    const scrolled = panel.scrollTop;

    const picker = el('select', { className: 'text_pole' }, ...s.buddies.map((x, i) => el('option', { value: i, textContent: x.name })));
    picker.value = editing;
    picker.addEventListener('change', () => { listOpen = false; editing = Number(picker.value); renderPanel(); });

    const add = button('+ New', async () => {
        const name = String(await ctx().Popup.show.input('New buddy', 'Name it:') ?? '').trim();
        if (!name) return;
        // Starts as a copy of Global, with no characters.
        s.buddies.push({ ...structuredClone(s.buddies[0]), name, chars: [] });
        editing = s.buddies.length - 1;
        save();
        renderPanel();
    });
    const remove = button('Delete', async () => {
        if (!await ctx().Popup.show.confirm('Delete buddy?', `"${item.name}" and its picture and lines will be removed.`)) return;
        s.buddies.splice(s.buddies.indexOf(item), 1);
        editing = 0;
        save();
        renderPanel();
    });
    remove.disabled = isGlobal;

    const source = el('select', { className: 'text_pole' },
        el('option', { value: 'avatar', textContent: "Character's avatar" }),
        el('option', { value: 'custom', textContent: 'My own image or GIF' }));
    source.value = item.source;
    source.addEventListener('change', () => { item.source = source.value; save(); test(); });

    const file = el('input', { type: 'file', accept: 'image/gif,image/png,image/webp,image/jpeg' });
    file.addEventListener('change', () => {
        const picked = file.files?.[0];
        if (!picked) return;
        if (!picked.type.startsWith('image/') || picked.size > MAX_IMAGE) {
            return globalThis.toastr?.warning('Pick an image or GIF under 1.5 MB.', 'Peek Buddy');
        }
        const reader = new FileReader();
        reader.onload = () => {
            item.image = String(reader.result);
            item.source = source.value = 'custom';
            save();
            test();
        };
        reader.readAsDataURL(picked);
    });

    const size = el('input', { type: 'range', min: 48, max: 160, step: 4, value: item.size });
    size.addEventListener('input', () => { item.size = Number(size.value); save(); test(); });

    let who;
    if (isGlobal) {
        who = check('Show for characters without their own buddy', s.globalOn, (on) => { s.globalOn = on; save(); });
    } else {
        const rows = [...ctx().characters].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
            const other = s.buddies.slice(1).find((x) => x !== item && x.chars.includes(c.avatar));
            const row = check(other ? `${c.name} (now: ${other.name})` : c.name, item.chars.includes(c.avatar), (on) => {
                assign(s, item, c.avatar, on);
                listOpen = true;
                save();
                renderPanel();
            });
            row.dataset.name = c.name.toLowerCase();
            return row;
        });
        const filter = el('input', { type: 'search', className: 'text_pole', placeholder: 'Find character…' });
        filter.addEventListener('input', () => rows.forEach((r) => { r.hidden = !r.dataset.name.includes(filter.value.toLowerCase()); }));
        // Stays open while ticking several characters.
        who = el('details', { open: listOpen || !item.chars.length },
            el('summary', { textContent: `Used by ${item.chars.length} character(s)` }), filter, el('div', { className: 'pb-chars' }, ...rows));
    }

    const labels = { waiting: 'While waiting', tap: 'When tapped', bye: 'Goodbye', fail: 'Stopped or failed' };
    const boxes = Object.entries(labels).map(([key, label]) => {
        const box = el('textarea', { className: 'text_pole', rows: 3, value: item.lines[key] });
        box.addEventListener('input', () => { item.lines[key] = box.value; save(); });
        return el('label', {}, label, box);
    });
    const style = el('select', { className: 'text_pole' }, ...Object.keys(STYLES).map((n) => el('option', { value: n, textContent: n })));
    const apply = button('Use these example lines', async () => {
        if (!await ctx().Popup.show.confirm('Replace lines?', `The lines of "${item.name}" will be overwritten.`)) return;
        item.lines = { ...STYLES[style.value] };
        save();
        renderPanel();
    });

    panel.replaceChildren(
        el('div', { className: 'pb-row' }, el('b', { textContent: 'Peek Buddy' }), button('✕', () => { panel.hidden = true; })),
        check('Enabled', s.enabled, (on) => {
            s.enabled = on;
            if (!on) { waiting = false; stopTimers(); buddy.classList.remove('pb-in'); }
            save();
        }),
        el('div', { className: 'pb-row' }, picker, add, remove),
        who,
        el('label', {}, 'Picture', source),
        el('label', {}, 'Import image or GIF (max 1.5 MB)', file),
        el('label', {}, 'Size', size),
        button('Test buddy', test),
        el('label', {}, 'Example style', style), apply,
        el('small', { textContent: 'One line per row, any language. {char} = character name.' }),
        ...boxes);
    panel.scrollTop = scrolled;
}

jQuery(() => {
    if (document.querySelector('.pb-buddy')) return;
    const { eventSource, eventTypes } = ctx();
    document.body.append(buddy);
    const open = el('div', { className: 'pb-button interactable fa-solid fa-face-smile-wink', title: 'Peek Buddy', tabIndex: 0, role: 'button' });
    panel = el('div', { className: 'pb-panel', hidden: true });
    document.querySelector('#leftSendForm')?.append(open);
    document.body.append(panel);
    for (const type of ['mousedown', 'touchstart', 'click']) panel.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    const toggle = () => {
        panel.hidden = !panel.hidden;
        // Start on the buddy of the character you are chatting with.
        if (!panel.hidden) editing = Math.max(0, settings().buddies.indexOf(buddyFor(settings(), character()?.avatar)));
        renderPanel();
    };
    open.addEventListener('click', toggle);
    open.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });

    picture.addEventListener('click', () => {
        say('tap');
        buddy.classList.remove('pb-poke');
        void buddy.offsetWidth; // restart the animation
        buddy.classList.add('pb-poke');
        if (!waiting) hideAfter(2000);
    });

    eventSource.on(eventTypes.GENERATION_AFTER_COMMANDS, (type, _options, dryRun) => { if (!ignored(type, dryRun)) start(); });
    eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, () => finish('bye'));
    eventSource.on(eventTypes.MESSAGE_RECEIVED, () => finish('bye'));
    eventSource.on(eventTypes.GENERATION_STOPPED, () => finish('fail'));
    // A moment's delay lets "message received" arrive first.
    eventSource.on(eventTypes.GENERATION_ENDED, () => setTimeout(() => finish('fail'), 800));
    eventSource.on(eventTypes.CHAT_CHANGED, () => {
        waiting = false;
        stopTimers();
        buddy.classList.remove('pb-in');
    });
    window.addEventListener('resize', place);
});
