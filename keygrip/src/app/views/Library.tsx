import { useState } from 'react';
import type { Asset, Film } from '../../engine/types.ts';
import { loadMore, pictureBlob, removeAsset, renameAsset, useLibrary } from '../state/library.ts';
import { addShots, openFilm, readFilm } from '../state/film.ts';
import { newId } from '../../engine/shot.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { fileName, saveFile } from '../host.ts';
import { Button, Choice, DialogBox, EditableName, Empty } from '../ui/controls.tsx';
import { FileButton, shotFrom, takeFiles, Thumb, useAssetUrl } from '../ui/Pictures.tsx';
import { draftFrom } from './draft.ts';

type Filter = 'all' | 'image' | 'video' | 'render' | 'generated';
export function LibraryView() {
  const { assets, more } = useLibrary(), [filter, setFilter] = useState<Filter>('all'), [open, setOpen] = useState<string | null>(null);
  const shown = assets.filter((a) => filter === 'all' || (filter === 'render' || filter === 'generated' ? a.origin === filter : a.kind === filter)), asset = assets.find((a) => a.id === open);
  return (
    <main className="view">
      <header className="view-head"><h1>Library</h1><Choice label="Show" hideLabel value={filter} options={[{ value: 'all', label: 'All' }, { value: 'image', label: 'Pictures' }, { value: 'video', label: 'Videos' }, { value: 'render', label: 'Exports' }, { value: 'generated', label: 'Generated' }]} onChange={setFilter} /><FileButton onFiles={(f) => void takeFiles(f, 'library')}>Add files</FileButton></header>
      {shown.length ? <div className="wall">{shown.map((a) => <button key={a.id} type="button" onClick={() => setOpen(a.id)} aria-label={a.name}><Thumb asset={a} /><span>{a.name}</span></button>)}</div>
        : <Empty title={filter === 'all' ? 'Your library is empty' : 'Nothing here yet'}><p>{filter === 'render' ? 'Films you export are kept here, and open again with every setting intact.' : filter === 'generated' ? 'Pictures and clips you generate are kept here.' : 'Add photos and videos, and use them in any film.'}</p></Empty>}
      {more && <Button onClick={() => void loadMore().catch(problem)}>Show more</Button>}
      {asset && <Detail asset={asset} onClose={() => setOpen(null)} />}
    </main>
  );
}

function Detail({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const url = useAssetUrl(asset), recipe = asset.recipe as { film?: unknown; prompt?: unknown } | null, film = recipe?.film ? readFilm(recipe.film) : null;
  const use = async () => { try { addShots([await shotFrom(`asset:${asset.id}`)]); onClose(); ui({ view: 'studio', panel: 'moves' }); } catch (e) { problem(e); } };
  const save = async () => { try { const ext = asset.mime.split('/')[1]?.replace('jpeg', 'jpg').split(';')[0] ?? 'bin'; if (await saveFile(await pictureBlob(asset.id), fileName(asset.name, ext))) toast('Saved.'); } catch (e) { problem(e); } };
  return (
    <DialogBox title={asset.kind === 'video' ? 'Video' : 'Picture'} wide onClose={onClose} footer={<><Button kind="danger" icon="trash" onClick={() => void removeAsset(asset.id).then(() => { onClose(); toast(`Deleted "${asset.name}".`); }, problem)}>Delete</Button><span className="grow" /><Button icon="save" onClick={() => void save()}>Save</Button>{film && <Button onClick={() => { openFilm({ ...(film as Film), id: newId() }); onClose(); ui({ view: 'studio' }); }}>Open this film</Button>}{typeof recipe?.prompt === 'string' && <Button onClick={() => { draftFrom(asset); onClose(); }}>Make another</Button>}<Button kind="primary" onClick={() => void use()}>Use in film</Button></>}>
      <div className="detail">{url && (asset.kind === 'video' ? <video src={url} controls autoPlay loop playsInline /> : <img src={url} alt={asset.name} />)}</div>
      <EditableName value={asset.name} placeholder="Untitled" label="Name" onCommit={(n) => void renameAsset(asset.id, n).catch(problem)} />
      <p className="fine">{asset.width} × {asset.height}{asset.duration ? `, ${asset.duration.toFixed(1)} s` : ''}, {(asset.bytes / 1e6).toFixed(1)} MB</p>
      {typeof recipe?.prompt === 'string' && <p className="prompt-used">{recipe.prompt}</p>}
    </DialogBox>
  );
}
