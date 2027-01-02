import { at, link, list, nearFullHd, number, query, text, tidy, type Library } from './common.ts';

const ORIENTATION = { tall: 'portrait', wide: 'landscape', square: 'square' };
/** Clips have no title. The address of their page says what they show: ".../video/waves-at-night-4873/". */
const named = (page: string) => { const words = /\/video\/([a-z\d-]*?)-?\d*\/?$/i.exec(page)?.[1].replaceAll('-', ' ').trim() ?? ''; return words ? words[0].toUpperCase() + words.slice(1) : 'Clip'; };

export const pexels: Library = {
  name: 'Pexels', url: 'https://api.pexels.com', kinds: ['image', 'video'], id: /^\d{1,15}$/, open: true,
  search: (q, { page, kind, shape }) => query(kind === 'video' ? '/v1/videos/search' : '/v1/search', { query: q, page, per_page: 40, orientation: shape && ORIENTATION[shape] }),
  find: (id, kind) => (kind === 'video' ? `/v1/videos/videos/${id}` : `/v1/photos/${id}`),
  read(body, kind) {
    const license = { license: 'Pexels License', mustCredit: false } as const;
    if (kind === 'video') return list(at(body, 'videos') ?? [body]).flatMap((clip) => {
      const files = nearFullHd(list(clip.video_files).filter((file) => text(file.file_type) === 'video/mp4' && link(file.link)).map((file) => ({ url: text(file.link), width: number(file.width), height: number(file.height), bytes: number(file.size) })));
      const id = text(clip.id), still = link(clip.image);
      return id && still && files[0] ? [{
        files: files.map((file) => file.url),
        picture: { id, source: 'pexels', kind, title: tidy(named(text(clip.url)), 120), thumb: still, width: files[0].width, height: files[0].height, duration: number(clip.duration), author: tidy(text(at(clip, 'user', 'name')), 120) || 'Unknown', ...license, page: link(clip.url) },
      }] : [];
    });
    return list(at(body, 'photos') ?? [body]).flatMap((photo) => {
      const id = text(photo.id), file = link(at(photo, 'src', 'original')), thumb = link(at(photo, 'src', 'medium'));
      return id && file && thumb ? [{
        files: [file],
        picture: { id, source: 'pexels', kind, title: tidy(text(photo.alt), 120) || 'Photo', thumb, width: number(photo.width), height: number(photo.height), author: tidy(text(photo.photographer), 120) || 'Unknown', ...license, page: link(photo.url) },
      }] : [];
    });
  },
  holds: (url) => url.hostname === 'images.pexels.com' || url.hostname === 'videos.pexels.com',
};
