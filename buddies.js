// Which buddy a character uses. buddies[0] is always the Global one.
export function buddyFor(settings, avatar) {
    const own = settings.buddies.slice(1).find((b) => b.chars.includes(avatar));
    if (own) return own;
    return settings.globalOn ? settings.buddies[0] : null;
}

/** A character belongs to at most one buddy. */
export function assign(settings, buddy, avatar, on) {
    for (const other of settings.buddies) other.chars = other.chars.filter((x) => x !== avatar);
    if (on) buddy.chars.push(avatar);
}

/** Creates the settings, keeping what was set up in version 1. */
export function migrate(saved, defaultLines) {
    saved.enabled ??= true;
    saved.globalOn ??= true;
    saved.buddies ??= [{
        name: 'Global', source: saved.source ?? 'avatar', image: saved.image ?? '', size: saved.size ?? 80,
        lines: { ...(saved.lines ?? defaultLines) }, chars: [],
    }];
    for (const key of ['source', 'image', 'size', 'lines', 'style']) delete saved[key];
    return saved;
}
