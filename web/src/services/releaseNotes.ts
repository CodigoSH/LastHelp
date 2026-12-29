import { escapeHTML } from '../escape';

/**
 * What a release says of itself, read from its published notes: a headline in bold, sometimes a paragraph, and a
 * list for each kind of change. A release has the kinds it needs, from one to all of them, and writes them in no
 * fixed order; a heading this page does not know is kept under its own name.
 */
export interface NoteItem {
    text: string;
    /** The points written under it. */
    sub: string[];
}

export interface NoteKind {
    /** The heading in lower case: 'added', 'security'… */
    id: string;
    /** The heading as it was written. */
    name: string;
    items: NoteItem[];
}

export interface ReleaseNotes {
    title: string;
    intro: string[];
    kinds: NoteKind[];
}

/** The kinds the project writes, in the order they are shown. */
export const NOTE_KINDS = ['added', 'changed', 'fixed', 'security', 'removed'] as const;

const rank = (kind: NoteKind): number => {
    const at = (NOTE_KINDS as readonly string[]).indexOf(kind.id);
    return at < 0 ? NOTE_KINDS.length : at;
};

export function parseReleaseNotes(markdown = ''): ReleaseNotes {
    const notes: ReleaseNotes = { title: '', intro: [], kinds: [] };
    let kind: NoteKind | undefined;
    // Pictures stay out: they would be asked of another server just by looking.
    for (const line of markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, '').split(/\r?\n/)) {
        const text = line.trim();
        if (!text) continue;

        const heading = text.match(/^#{1,6}\s+(.+?)\s*#*$/)?.[1];
        if (heading) {
            const id = heading.toLowerCase();
            // The same heading twice is one kind.
            kind = notes.kinds.find(k => k.id === id);
            if (!kind) notes.kinds.push(kind = { id, name: heading, items: [] });
            continue;
        }

        const point = text.match(/^[-*]\s+(.+)$/)?.[1];
        if (!kind) {
            const bold = text.match(/^\*\*(.+)\*\*$/)?.[1];
            if (bold && !notes.title) notes.title = bold;
            else notes.intro.push(point ?? text);
            continue;
        }

        const last = kind.items.at(-1);
        const under = /^\s/.test(line) && last;
        if (point && under) last.sub.push(point);
        else if (point || !last) kind.items.push({ text: point ?? text, sub: [] });
        // A line that is not a point goes on with the one above it.
        else if (last.sub.length) last.sub.push(`${last.sub.pop()} ${text}`);
        else last.text += ` ${text}`;
    }
    notes.kinds = notes.kinds.filter(k => k.items.length > 0).sort((a, b) => rank(a) - rank(b));
    return notes;
}

/** How many changes there are, not counting the points under each. */
export const countChanges = (notes: ReleaseNotes): number => notes.kinds.reduce((n, k) => n + k.items.length, 0);

/** Bold and code are all a note is written with; everything else is shown as typed, and nothing is a link. */
const inline = (text: string): string =>
    escapeHTML(text)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

/** One change as markup: "**Name**: what it does" puts the name on a line of its own. */
export function noteItemHtml(text: string): string {
    const named = text.match(/^\*\*([^*]+)\*\*:?\s+(.+)$/);
    if (!named) return inline(text);
    const rest = named[2]!;
    return `<b class="um-note-name">${escapeHTML(named[1]!.replace(/\.$/, ''))}</b>${inline(rest.charAt(0).toUpperCase() + rest.slice(1))}`;
}
