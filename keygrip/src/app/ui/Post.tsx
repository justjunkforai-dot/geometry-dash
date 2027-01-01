import { useState } from 'react';
import { toSrt } from '../../engine/captions.ts';
import { plainLine } from '../../engine/narration.ts';
import type { Post } from '../../engine/types.ts';
import { fileName, saveFile } from '../host.ts';
import { still } from '../play/export.ts';
import { now } from '../play/player.ts';
import { timingFor } from '../play/voice.ts';
import { useChannels } from '../state/channels.ts';
import { edit, useFilm } from '../state/film.ts';
import { pictureBlob, useLibrary } from '../state/library.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { creditsOf, writePost } from '../story.ts';
import { Button, DialogBox } from './controls.tsx';
import { useAssetUrl } from './Pictures.tsx';

const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); } catch { toast('The browser did not allow copying. Select the text and copy it by hand.', { kind: 'problem' }); } };

/** Everything that goes with the video when it is posted. */
export function PostDialog() {
  const film = useFilm((s) => s.film), assets = useLibrary((s) => s.assets), channel = useChannels((s) => s.channels.find((c) => c.id === film.channel)), [busy, setBusy] = useState<AbortController | null>(null), post: Post = film.post ?? { titles: [], description: '', tags: [] }, credits = creditsOf(film);
  const render = assets.find((a) => a.origin === 'render' && (a.recipe as { film?: { id?: string } } | null)?.film?.id === film.id), url = useAssetUrl(render), script = film.shots.map((s) => plainLine(s.line ?? '')).filter(Boolean).join(' ');
  const set = (p: Partial<Post>, tag: string) => edit((f) => ({ ...f, post: { ...post, ...p } }), `post.${tag}`), close = () => { busy?.abort(); ui({ dialog: null }); };
  const write = async () => { const c = new AbortController(); setBusy(c); try { const p = await writePost(script, channel?.about, c.signal); edit((f) => ({ ...f, post: p })); } catch (e) { problem(e); } finally { setBusy(null); } };
  const tags = post.tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' '), whole = [post.description, credits.length ? `Photos:\n${credits.join('\n')}` : '', tags].filter(Boolean).join('\n\n');
  const save = async (make: () => Promise<Blob>, ext: string, tail = '') => { try { if (await saveFile(await make(), fileName(`${film.name}${tail}`, ext))) toast('Saved.'); } catch (e) { problem(e); } };
  return (
    <DialogBox title="Post" wide onClose={close} footer={<><Button onClick={() => void copy(whole, 'Description and tags')} disabled={!whole}>Copy description and tags</Button>{render ? <Button kind="primary" icon="save" onClick={() => void save(() => pictureBlob(render.id), render.mime.includes('webm') ? 'webm' : 'mp4')}>Save video</Button> : <Button kind="primary" onClick={() => ui({ dialog: 'export' })}>Export video</Button>}</>}>
      <div className="post">
        {url && <video className="post-video" src={url} controls playsInline />}
        <div className="form">
          <div className="post-head"><h3>Title</h3>{script && <Button kind="quiet" icon="retry" disabled={!!busy} onClick={() => void write()}>{busy ? 'Writing' : post.titles.length ? 'Write it again' : 'Write it for me'}</Button>}</div>
          <ul className="post-titles">{(post.titles.length ? post.titles : ['']).map((t, i) => <li key={i}><input aria-label={`Title ${i + 1}`} value={t} maxLength={100} placeholder={film.name || 'Title'} onChange={(e) => set({ titles: Object.assign([...post.titles], { [i]: e.target.value }) }, `title${i}`)} /><span className="num" data-long={t.length > 70 || undefined}>{t.length}</span><Button kind="quiet" icon="copy" aria-label={`Copy title ${i + 1}`} disabled={!t} onClick={() => void copy(t, 'Title')} /></li>)}</ul>
          <label className="field"><span>Description</span><textarea rows={4} value={post.description} maxLength={2000} onChange={(e) => set({ description: e.target.value }, 'description')} /></label>
          <label className="field"><span>Tags, separated by commas</span><input defaultValue={post.tags.join(', ')} key={post.tags.join()} onBlur={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean) }, 'tags')} /></label>
          {credits.length > 0 && <div className="credits"><h3>Photo credits</h3><p className="fine">These licences ask for a credit, so they are copied along with the description.</p><ul>{credits.map((c) => <li key={c}>{c}</li>)}</ul></div>}
          <div className="row"><Button icon="picture" onClick={() => void save(() => still(film, now(), 1080, false), 'png', ' cover')}>Save a cover</Button>{script && <Button icon="text" onClick={() => void save(async () => new Blob([toSrt(film, timingFor(film))], { type: 'application/x-subrip' }), 'srt')}>Save subtitles</Button>}</div>
          <p className="fine">The cover is the frame under the playhead, without captions. YouTube and TikTok ask you to say so when realistic pictures or voices are made by AI.</p>
        </div>
      </div>
    </DialogBox>
  );
}
