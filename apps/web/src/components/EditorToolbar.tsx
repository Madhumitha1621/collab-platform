import { useEditorState, type Editor } from '@tiptap/react';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useFeedback } from './Feedback';

const MOD = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl+';

/** Accepts full links, email addresses and bare domains; anything else (e.g. javascript:) is refused. */
export function normalizeLink(value: string): string | null {
  const text = value.trim();
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(text)) return text;
  if (/^[^\s@:/]+@[^\s@]+\.[^\s@]+$/.test(text)) return `mailto:${text}`;
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (/\s/.test(text) || (candidate !== text && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text))) return null;
  try {
    const { hostname } = new URL(candidate);
    return hostname.includes('.') || hostname === 'localhost' ? candidate : null;
  } catch {
    return null;
  }
}

export function EditorToolbar({ editor }: { editor: Editor }) {
  const { prompt } = useFeedback();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      link: e.isActive('link'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  async function editLink() {
    const href = await prompt({
      title: state.link ? 'Edit link' : 'Add link',
      label: 'Web or email address',
      action: state.link ? 'Update link' : 'Add link',
      initial: (editor.getAttributes('link').href as string | undefined) ?? '',
      placeholder: 'example.com',
      validate: (value) => (normalizeLink(value) ? null : 'Enter an address like example.com or name@example.com'),
    });
    if (!href) return;
    const link = { href: normalizeLink(href)! };
    // With nothing selected there is no text to link, so the address itself is inserted.
    if (editor.state.selection.empty && !state.link) {
      chain().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: link }] }).run();
    } else {
      chain().extendMarkRange('link').setLink(link).run();
    }
  }

  const tool = (label: string, Icon: LucideIcon, run: () => void, options: { active?: boolean; keys?: string; disabled?: boolean } = {}) => (
    <button
      type="button"
      className={options.active ? 'tool active' : 'tool'}
      aria-label={label}
      aria-pressed={options.active}
      title={options.keys ? `${label} (${MOD}${options.keys})` : label}
      // Keep focus (and the selection) in the editor so the next keystroke isn't lost.
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      disabled={options.disabled}
    >
      <Icon size={18} aria-hidden />
    </button>
  );

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <div className="tool-group">
        {tool('Undo', Undo2, () => chain().undo().run(), { keys: 'Z', disabled: !state.canUndo })}
        {tool('Redo', Redo2, () => chain().redo().run(), { keys: 'Shift+Z', disabled: !state.canRedo })}
      </div>
      <div className="tool-group">
        {tool('Heading 1', Heading1, () => chain().toggleHeading({ level: 1 }).run(), { active: state.h1, keys: 'Alt+1' })}
        {tool('Heading 2', Heading2, () => chain().toggleHeading({ level: 2 }).run(), { active: state.h2, keys: 'Alt+2' })}
        {tool('Heading 3', Heading3, () => chain().toggleHeading({ level: 3 }).run(), { active: state.h3, keys: 'Alt+3' })}
      </div>
      <div className="tool-group">
        {tool('Bold', Bold, () => chain().toggleBold().run(), { active: state.bold, keys: 'B' })}
        {tool('Italic', Italic, () => chain().toggleItalic().run(), { active: state.italic, keys: 'I' })}
        {tool('Strikethrough', Strikethrough, () => chain().toggleStrike().run(), { active: state.strike, keys: 'Shift+S' })}
        {tool('Inline code', Code, () => chain().toggleCode().run(), { active: state.code, keys: 'E' })}
        {tool('Link', LinkIcon, () => void editLink(), { active: state.link })}
      </div>
      <div className="tool-group">
        {tool('Bullet list', List, () => chain().toggleBulletList().run(), { active: state.bullet, keys: 'Shift+8' })}
        {tool('Numbered list', ListOrdered, () => chain().toggleOrderedList().run(), { active: state.ordered, keys: 'Shift+7' })}
        {tool('Quote', Quote, () => chain().toggleBlockquote().run(), { active: state.quote, keys: 'Shift+B' })}
        {tool('Code block', SquareCode, () => chain().toggleCodeBlock().run(), { active: state.codeBlock, keys: 'Alt+C' })}
        {tool('Divider', Minus, () => chain().setHorizontalRule().run())}
      </div>
    </div>
  );
}
