'use client';

import { HOMEWORK_MAX_FILE_BYTES, MINDX_SCRATCH_UPLOAD, scratchProjectPath } from '@/lib/homework';
import { BookOpen, Code2, Loader2, RotateCcw, Send, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styles from './scratch-workspace.module.css';

type Props = {
  projectUrl: string;
  guide: ReactNode;
  onSubmit?: (scratchState: string) => Promise<void>;
};

type Pending = {
  id: string;
  timer: number;
  resolve: (message: { bytes?: ArrayBuffer; title?: string }) => void;
  reject: (error: Error) => void;
};

async function uploadScratchProject(bytes: ArrayBuffer, title?: string) {
  if (bytes.byteLength > HOMEWORK_MAX_FILE_BYTES) throw new Error('Dự án Scratch vượt quá giới hạn 50 MB.');
  const name = (title?.replace(/[/\\:%?#\u0000-\u001f]/g, '_').trim().slice(0, 100) || 'Bai-lam-Scratch')
    .replace(/\.sb3$/i, '');
  const data = new FormData();
  data.set('files', new File([bytes], `${name}.sb3`, { type: 'application/octet-stream' }));
  const response = await fetch(MINDX_SCRATCH_UPLOAD, { method: 'POST', body: data, signal: AbortSignal.timeout(90_000) });
  const body = await response.json().catch(() => null);
  const path = scratchProjectPath(body?.link);
  if (!response.ok || !path) throw new Error('Kho MindX chưa nhận được dự án. Em hãy thử nộp lại.');
  return path;
}

export function ScratchWorkspace({ projectUrl, guide, onSubmit }: Props) {
  const channel = useId();
  const guideId = `${channel}-guide`;
  const frame = useRef<HTMLIFrameElement>(null);
  const guideToggle = useRef<HTMLButtonElement>(null);
  const guideTitle = useRef<HTMLHeadingElement>(null);
  const pending = useRef<Pending | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const practiceCopy = !onSubmit;
  const hash = new URLSearchParams({ channel }).toString();

  const send = useCallback((kind: 'load' | 'export', bytes?: ArrayBuffer) => {
    return new Promise<{ bytes?: ArrayBuffer; title?: string }>((resolve, reject) => {
      const target = frame.current?.contentWindow;
      if (!target || pending.current) {
        reject(new Error('Trình Scratch đang bận. Em hãy thử lại.'));
        return;
      }
      const id = crypto.randomUUID();
      const timer = window.setTimeout(() => {
        pending.current = null;
        reject(new Error('Scratch phản hồi chậm. Em hãy thử lại.'));
      }, 30_000);
      pending.current = { id, timer, resolve, reject };
      // The iframe is sandboxed with an opaque origin. The window and channel identify it.
      target.postMessage({ channel, kind, requestId: id, bytes }, '*', bytes ? [bytes] : []);
    });
  }, [channel]);

  useEffect(() => {
    const controller = new AbortController();
    let opening = false;
    const ping = () => frame.current?.contentWindow?.postMessage({ channel, kind: 'ping' }, '*');
    const heartbeat = window.setInterval(ping, 750);
    const timeout = window.setTimeout(() => {
      window.clearInterval(heartbeat);
      setError('Scratch tải lâu hơn dự kiến. Em hãy thử mở lại.');
      setState('error');
    }, 45_000);

    async function openProject() {
      try {
        const response = await fetch(projectUrl, { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 204) {
          setError('');
          setState('ready');
          return;
        }
        if (!response.ok) throw new Error('Chưa mở được dự án đã lưu. Em hãy thử lại.');
        await send('load', await response.arrayBuffer());
        if (!controller.signal.aborted) {
          setError('');
          setState('ready');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Chưa mở được dự án đã lưu.');
          setState('error');
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }

    function receive(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.origin !== 'null' || event.data?.channel !== channel) return;
      const message = event.data;
      if (message.kind === 'ready') {
        if (opening) return;
        opening = true;
        window.clearInterval(heartbeat);
        void openProject();
        return;
      }
      if (message.kind === 'error') {
        window.clearInterval(heartbeat);
        window.clearTimeout(timeout);
        setError(message.message);
        setState('error');
        return;
      }
      const current = pending.current;
      if (!current || current.id !== message.requestId) return;
      window.clearTimeout(current.timer);
      pending.current = null;
      if (message.kind === 'failed') current.reject(new Error(message.message));
      else current.resolve(message);
    }

    window.addEventListener('message', receive);
    ping();
    return () => {
      window.removeEventListener('message', receive);
      controller.abort();
      window.clearInterval(heartbeat);
      window.clearTimeout(timeout);
      if (pending.current) {
        window.clearTimeout(pending.current.timer);
        pending.current.reject(new Error('Trình Scratch đã đóng.'));
        pending.current = null;
      }
    };
  }, [attempt, channel, projectUrl, send]);

  useEffect(() => {
    if (guideOpen) guideTitle.current?.focus({ preventScroll: true });
  }, [guideOpen]);

  function closeGuide() {
    setGuideOpen(false);
    guideToggle.current?.focus({ preventScroll: true });
  }

  async function handleSubmit() {
    if (state !== 'ready' || busy || !onSubmit) return;
    setBusy(true);
    setError('');
    try {
      const { bytes, title } = await send('export');
      if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength) throw new Error('Scratch chưa tạo được dự án.');
      await onSubmit(await uploadScratchProject(bytes, title));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa nộp được bài Scratch.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.workspace} aria-labelledby="scratch-workspace-title">
      <header className={styles.toolbar}>
        <div className={styles.workspaceHeading}>
          <h2 id="scratch-workspace-title">
            <Code2 size={19} aria-hidden="true" />
            {practiceCopy ? 'Luyện tập Scratch' : 'Thực hành Scratch'}
          </h2>
          {practiceCopy && <span className={styles.practiceNote}>Bản luyện tập từ bài đã nộp</span>}
        </div>
        <div className={styles.toolbarActions}>
          <button
            ref={guideToggle}
            type="button"
            className={styles.guideToggle}
            aria-expanded={guideOpen}
            aria-controls={guideId}
            onClick={() => guideOpen ? closeGuide() : setGuideOpen(true)}
          >
            <span className={styles.guideMascot} aria-hidden="true" />
            Hướng dẫn
          </button>
          {onSubmit && (
            <button type="button" className={styles.submit} onClick={() => void handleSubmit()} disabled={busy || state !== 'ready'}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
              {busy ? 'Đang nộp…' : 'Nộp bài'}
            </button>
          )}
        </div>
      </header>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.workArea}>
        <div className={styles.editor}>
          {state === 'error' && (
            <button type="button" className={styles.retry} onClick={() => {
              setError('');
              setState('loading');
              setAttempt((value) => value + 1);
            }}><RotateCcw size={16} /> Mở lại Scratch</button>
          )}
          {state === 'loading' && <p role="status" className={styles.message}><Loader2 size={17} className="animate-spin" /> Đang mở Scratch…</p>}
          <div className={styles.canvas} data-ready={state === 'ready'} tabIndex={state === 'ready' ? 0 : undefined} aria-label="Khu vực trình biên tập Scratch">
            <iframe key={attempt} ref={frame} title="Trình biên tập Scratch"
              src={`/hoc-vien/scratch/editor.html#${hash}`} sandbox="allow-scripts allow-downloads" />
          </div>
        </div>
        <aside
          id={guideId}
          className={styles.guide}
          hidden={!guideOpen}
          aria-labelledby={`${guideId}-title`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              closeGuide();
            }
          }}
        >
          <header className={styles.guideHeader}>
            <h3 id={`${guideId}-title`} ref={guideTitle} tabIndex={-1}>
              <BookOpen size={18} aria-hidden="true" /> Hướng dẫn thực hành
            </h3>
            <button type="button" className={styles.closeGuide} onClick={closeGuide} aria-label="Đóng hướng dẫn">
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          {guide}
        </aside>
      </div>
      <footer className={styles.workspaceFooter}>
        <a className={styles.credit} href="https://github.com/scratchfoundation/scratch-editor" target="_blank" rel="noreferrer">Mã nguồn Scratch</a>
        {state === 'ready' && <p className={styles.mobileHint}>Vuốt ngang để xem sân khấu và nhân vật</p>}
      </footer>
    </section>
  );
}
