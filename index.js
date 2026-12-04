// Peek Buddy: a little character that keeps you company while a reply is being made.
// No AI calls; it never touches the chat or the input.
import { STYLES, pickLine } from './lines.js';

const KEY = 'peekBuddy';
const MAX_IMAGE = 1.5 * 1024 * 1024;
const ctx = () => SillyTavern.getContext();

function settings() {
    const all = ctx().extensionSettings;
    all[KEY] ??= {};
    const defaults = { enabled: true, source: 'avatar', image: '', size: 80, style: 'Jahil (Indo)', lines: { ...STYLES['Jahil (Indo)'] } };
    for (const [key, value] of Object.entries(defaults)) all[KEY][key] ??= value;
    return all[KEY];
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

const character = () => {
    const c = ctx();
    if (!c.groupId) return c.characters[c.characterId];
    const message = [...c.chat].reverse().find((m) => !m.is_user && !m.is_system);
    return c.characters.find((x) => x.name === message?.name);
};

function pictureSource() {
    const s = settings();
    if (s.source === 'custom' && s.image) return s.image;
    const avatar = character()?.avatar;
    return avatar && avatar !== 'none' ? ctx().getThumbnailUrl('avatar', avatar) : '';
}

function say(kind) {
    last = pickLine(settings().lines[kind], character()?.name ?? 'Dia', last);
    bubble.textContent = last;
    bubble.hidden = !last;
}

function place() {
    const form = document.querySelector('#send_form');
    if (form) buddy.style.bottom = `${window.innerHeight - form.getBoundingClientRect().top - 4}px`;
}

function show(kind) {
    clearTimeout(leave);
    const source = pictureSource();
    picture.hidden = !source;
    if (source && picture.getAttribute('src') !== source) picture.src = source;
    buddy.classList.toggle('pb-round', !(settings().source === 'custom' && settings().image));
    buddy.style.setProperty('--pb-size', `${settings().size}px`);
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
    if (!settings().enabled) return;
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

function settingsPanel() {
    const s = settings();
    const save = () => ctx().saveSettingsDebounced();
    const enabled = el('input', { type: 'checkbox', checked: s.enabled });
    enabled.addEventListener('change', () => {
        s.enabled = enabled.checked;
        if (!s.enabled) { waiting = false; stopTimers(); buddy.classList.remove('pb-in'); }
        save();
    });
    const source = el('select', { className: 'text_pole' },
        el('option', { value: 'avatar', textContent: "Character's avatar" }),
        el('option', { value: 'custom', textContent: 'My own image or GIF' }));
    source.value = s.source;
    source.addEventListener('change', () => { s.source = source.value; save(); });

    const file = el('input', { type: 'file', accept: 'image/gif,image/png,image/webp,image/jpeg' });
    file.addEventListener('change', () => {
        const picked = file.files?.[0];
        if (!picked) return;
        if (!picked.type.startsWith('image/') || picked.size > MAX_IMAGE) {
            return globalThis.toastr?.warning('Pick an image or GIF under 1.5 MB.', 'Peek Buddy');
        }
        const reader = new FileReader();
        reader.onload = () => {
            s.image = String(reader.result);
            s.source = source.value = 'custom';
            save();
            test();
        };
        reader.readAsDataURL(picked);
    });

    const size = el('input', { type: 'range', min: 48, max: 160, step: 4, value: s.size });
    size.addEventListener('input', () => { s.size = Number(size.value); save(); test(); });

    const boxes = {};
    const labels = { waiting: 'While waiting', tap: 'When tapped', bye: 'Goodbye', fail: 'Stopped or failed' };
    for (const [key, label] of Object.entries(labels)) {
        const box = el('textarea', { className: 'text_pole', rows: 3, value: s.lines[key] });
        box.addEventListener('input', () => { s.lines[key] = box.value; save(); });
        boxes[key] = el('label', {}, label, box);
    }
    const style = el('select', { className: 'text_pole' }, ...Object.keys(STYLES).map((n) => el('option', { value: n, textContent: n })));
    style.value = s.style;
    const apply = el('button', { type: 'button', className: 'menu_button', textContent: 'Use these example lines' });
    apply.addEventListener('click', async () => {
        if (!await ctx().Popup.show.confirm('Replace lines?', 'Your current lines will be overwritten.')) return;
        s.style = style.value;
        s.lines = { ...STYLES[style.value] };
        for (const key of Object.keys(labels)) boxes[key].querySelector('textarea').value = s.lines[key];
        save();
    });
    const preview = el('button', { type: 'button', className: 'menu_button', textContent: 'Test buddy' });
    preview.addEventListener('click', test);

    return el('div', { className: 'pb-settings' },
        el('div', { className: 'inline-drawer' },
            el('div', { className: 'inline-drawer-toggle inline-drawer-header' },
                el('b', { textContent: 'Peek Buddy' }),
                el('div', { className: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
            el('div', { className: 'inline-drawer-content' },
                el('label', { className: 'checkbox_label' }, enabled, el('span', { textContent: 'Enabled' })),
                el('label', {}, 'Picture', source),
                el('label', {}, 'Import image or GIF (max 1.5 MB)', file),
                el('label', {}, 'Size', size),
                el('label', {}, 'Speaking style', style), apply,
                el('small', { textContent: 'One line per row, any language. {char} = character name.' }),
                ...Object.values(boxes), preview)));
}

function test() {
    if (waiting) return;
    show('waiting');
    hideAfter(3000);
}

jQuery(() => {
    if (document.querySelector('.pb-buddy')) return;
    const { eventSource, eventTypes } = ctx();
    document.body.append(buddy);
    document.querySelector('#extensions_settings2')?.append(settingsPanel());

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
