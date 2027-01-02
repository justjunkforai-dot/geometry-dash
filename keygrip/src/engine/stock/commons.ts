import { at, link, list, MAX_BYTES, MAX_PIXELS, MAX_WIDTH, MIN_SIDE, nearFullHd, number, query, text, tidy, type Library } from './common.ts';

const META = 'LicenseShortName|Artist|AttributionRequired|Restrictions';
/** Wikimedia lets web pages read its answers only when they say so in the address. It makes no difference to anybody else. */
const ANYONE = { action: 'query', format: 'json', formatversion: 2, origin: '*' };
const ASK = {
  image: { ...ANYONE, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: META, iiextmetadatalanguage: 'en' },
  video: { ...ANYONE, prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viextmetadatafilter: META, viextmetadatalanguage: 'en', viurlwidth: 500 },
};
/** The width of the small version is part of its address. */
const atWidth = (address: string, width: number) => (!address.includes('/thumb/') ? address : address.replace(/\/((?:[\w-]+-)?)\d+px-(?=[^/]*$)/, `/$1${width}px-`));

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
/** Names are written as HTML, with parts that are only meant for machines. */
const plain = (html: string) => tidy(html
  .replace(/<(\w+)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (name ? ENTITIES[name.toLowerCase()] ?? all : String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex, 16))))), 120);

export const commons: Library = {
  name: 'Wikimedia Commons', url: 'https://commons.wikimedia.org', kinds: ['image', 'video'], id: /^\d{1,15}$/, open: true,
  // Everything but words is removed first, because signs such as ":" and "/" are search commands there.
  search: (q, { page, kind }) => query('/w/api.php', {
    ...ASK[kind], generator: 'search', gsrnamespace: 6, gsrlimit: 40, gsroffset: (page - 1) * 40, iiurlwidth: kind === 'image' ? 500 : undefined,
    gsrsearch: `${q.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()} filetype:${kind === 'image' ? 'bitmap' : 'video'} filew:>${MIN_SIDE[kind] - 1} fileh:>${MIN_SIDE[kind] - 1}`,
  }),
  find: (id, kind) => query('/w/api.php', { ...ASK[kind], pageids: id, iiurlwidth: kind === 'image' ? MAX_WIDTH : undefined }),
  read: (body, kind) => list(at(body, 'query', 'pages')).sort((a, b) => number(a.index) - number(b.index)).flatMap((page) => {
    const info = list(kind === 'image' ? page.imageinfo : page.videoinfo)[0], id = text(page.pageid), file = link(info?.url);
    if (!id || !file) return [];
    const meta = (name: string) => text(at(info, 'extmetadata', name, 'value')), license = plain(meta('LicenseShortName')), mime = text(info.mime), width = number(info.width), height = number(info.height), bytes = number(info.size);
    // "CC BY-NC" and "CC BY-ND" do not pass, and neither do files that a trademark or a portrait right limits.
    if (!/^(CC0|Public domain|CC BY(-SA)?)(\s[\d.]+.*)?$/i.test(license) || meta('Restrictions').trim()) return [];
    const common = {
      id, source: 'commons', kind, title: tidy(text(page.title).replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replaceAll('_', ' '), 120),
      author: plain(meta('Artist')) || 'Unknown', license, mustCredit: /^CC BY/i.test(license) || meta('AttributionRequired') === 'true', page: link(info.descriptionurl),
    } as const;
    if (kind === 'image') {
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) return [];
      const smaller = link(info.thumburl), huge = width > MAX_WIDTH || width * height > MAX_PIXELS || bytes > MAX_BYTES / 2;
      return [{ files: [huge && smaller ? smaller : file], picture: { ...common, thumb: atWidth(smaller || file, 500), width, height } }];
    }
    // Uploads may be Ogg or MPEG, which browsers do not play. The versions made from them are WebM.
    const duration = number(info.duration), still = link(info.thumburl);
    const files = nearFullHd([
      ...list(info.derivatives).filter((version) => /^video\/(webm|mp4)\b/.test(text(version.type)) && version.transcodekey).map((version) => ({ url: link(version.src), width: number(version.width), height: number(version.height), bytes: (number(version.bandwidth) * duration) / 8 })),
      ...(/^video\/(webm|mp4)$/.test(mime) ? [{ url: file, width, height, bytes }] : []),
    ].filter((version) => version.url));
    return still && files[0] ? [{ files: files.map((version) => version.url), picture: { ...common, thumb: still, width: files[0].width, height: files[0].height, duration: Math.round(duration * 10) / 10 } }] : [];
  }),
  holds: (url) => url.hostname === 'upload.wikimedia.org',
};
