'use client'

import { useEffect, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import { TableKit } from '@tiptap/extension-table'
import { AlignCenter, Bold, Italic, Link2, List, ListOrdered, Redo2, Underline, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { isWebUrl } from '@/lib/new-candidates'
import { RECRUITMENT_EMAIL_FIELDS, RECRUITMENT_EMAIL_LINKS } from '@/lib/new-candidate-email-settings'

export function CandidateEmailRichEditor({ html, onChange, disabled, mode = 'email' }: { html: string; onChange: (html: string) => void; disabled: boolean; mode?: 'email' | 'note' }) {
  const note = mode === 'note'
  const label = note ? 'Ghi chú phỏng vấn' : 'Nội dung mẫu email'
  const [showLink, setShowLink] = useState(false)
  const [url, setUrl] = useState('')
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), TextStyle, Color, TextAlign.configure({ types: ['heading', 'paragraph'] }), TableKit],
    content: html,
    editorProps: { attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, class: `tps-recruit-editor ${note ? 'min-h-44' : 'min-h-64'} px-4 py-4 outline-none sm:px-6` } },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  })
  useEffect(() => { editor?.setEditable(!disabled, false) }, [editor, disabled])
  const active = useEditorState({ editor, selector: ({ editor }) => ({
    bold: editor?.isActive('bold'), italic: editor?.isActive('italic'), underline: editor?.isActive('underline'),
    heading: editor?.isActive('heading', { level: 2 }), center: editor?.isActive({ textAlign: 'center' }),
    bullet: editor?.isActive('bulletList'), ordered: editor?.isActive('orderedList'),
  }) })
  if (!editor) return <div className="min-h-64 rounded-lg border border-border" aria-busy="true" />

  const buttons = [
    { label: 'Đậm', icon: Bold, active: active?.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: 'Nghiêng', icon: Italic, active: active?.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: 'Gạch chân', icon: Underline, active: active?.underline, run: () => editor.chain().focus().toggleUnderline().run() },
    { label: 'Danh sách', icon: List, active: active?.bullet, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Danh sách số', icon: ListOrdered, active: active?.ordered, run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: 'Căn giữa', icon: AlignCenter, active: active?.center, run: () => editor.chain().focus().toggleTextAlign('center').run() },
    { label: 'Liên kết', icon: Link2, active: showLink, run: () => { setUrl(editor.getAttributes('link').href || ''); setShowLink(value => !value) } },
    { label: 'Hoàn tác', icon: Undo2, run: () => editor.chain().focus().undo().run() },
    { label: 'Làm lại', icon: Redo2, run: () => editor.chain().focus().redo().run() },
  ]

  function insertField(key: string) {
    if (!editor) return
    if (key === 'cv' || key === 'meet') {
      editor.chain().focus().insertContent({ type: 'text', text: RECRUITMENT_EMAIL_FIELDS[key], marks: [{ type: 'link', attrs: { href: RECRUITMENT_EMAIL_LINKS[key] } }] }).unsetLink().run()
    } else if (key) {
      editor.chain().focus().insertContent({ type: 'text', text: `{{${key}}}` }).run()
    }
  }

  return <div className="overflow-hidden rounded-lg border border-border bg-background focus-within:border-primary/50">
    <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/50 p-2" role="group" aria-label={`Định dạng ${label.toLowerCase()}`}>
      <Button type="button" variant={active?.heading ? 'secondary' : 'ghost'} size="sm" aria-pressed={active?.heading} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>Tiêu đề</Button>
      {buttons.map(({ label, icon: Icon, active, run }) => <Button key={label} type="button" variant={active ? 'secondary' : 'ghost'} size="icon" className="size-8" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={run}><Icon className="size-4" /></Button>)}
      <label className="flex items-center gap-1 px-1 text-xs text-muted-foreground">Màu chữ <input type="color" defaultValue="#d0021b" disabled={disabled} onChange={event => editor.chain().focus().setColor(event.target.value).run()} className="size-6 cursor-pointer rounded border border-border" /></label>
      {!note && <select aria-label="Chèn dữ liệu từ phiếu" className="h-8 max-w-full rounded-md border border-border bg-background px-2 text-xs" value="" disabled={disabled} onChange={event => insertField(event.target.value)}>
        <option value="">Chèn trường tự điền…</option>
        {Object.entries(RECRUITMENT_EMAIL_FIELDS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>}
    </div>
    {showLink && <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
      <Input className="min-w-44 flex-1" aria-label="Địa chỉ liên kết" placeholder="https://…" value={url} disabled={disabled} onChange={event => setUrl(event.target.value)} />
      <Button type="button" size="sm" disabled={disabled || !isWebUrl(url.trim())} onClick={() => {
        if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href: url.trim() } }] }).unsetLink().run()
        else editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
        setShowLink(false)
      }}>Áp dụng</Button>
      <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setShowLink(false) }}>Bỏ link</Button>
    </div>}
    <EditorContent editor={editor} className="max-h-[42dvh] overflow-auto text-sm leading-6 [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_h2]:my-3 [&_h2]:text-lg [&_h2]:font-semibold [&_li_p]:m-0 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_table]:my-3 [&_table]:w-full [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:bg-muted/40 [&_th]:p-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6" />
  </div>
}
