import { at, entry, link, list, MAX_BYTES, MAX_PIXELS, number, plainHttps, query, text, tidy, type Library } from './common.ts';

/** Companies and other agencies keep their rights in what they let NASA show. */
const PARTNERS = /\b(ESA|JAXA|CSA|ASI|CNES|DLR|Roscosmos|SpaceX|Rocket Lab|Boeing|Northrop|Lockheed|Blue Origin|United Launch Alliance|ULA|Axiom|Sierra (Space|Nevada)|Arianespace|Intuitive Machines|Firefly|Getty|Reuters|Associated Press|AP)\b/i;
const secure = (address: string) => address.replace(/^http:\/\/(?=images-assets\.nasa\.gov\/)/, 'https://');
/** Ids may hold spaces and question marks, and the addresses in the answers are not encoded. */
const inFolder = (collection: string, file: string) => { const folder = secure(collection).replace(/[^/]*$/, ''); return `${folder.replace(/[\s?#]/g, encodeURIComponent)}${encodeURIComponent(file)}`; };
/** "0:01:04" or "15.04 s". */
const secondsIn = (time: string) => (time.includes(':') ? time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : parseFloat(time)) || 0;

export const nasa: Library = {
  // The search may be read from any page, but the files may not.
  name: 'NASA', url: 'https://images-api.nasa.gov', kinds: ['image', 'video'], id: /^[^\p{Cc}]{1,250}$/u, open: false,
  // Every clip needs a second question about its length, so there are fewer of them on a page.
  search: (q, { page, kind }) => query('/search', { q, media_type: kind, page, page_size: kind === 'video' ? 36 : 60 }),
  find: (id, kind) => query('/search', { nasa_id: id, media_type: kind }),
  read: (body, kind) => list(at(body, 'collection', 'items')).flatMap((found) => {
    const item = list(found.data)[0] ?? {}, id = text(item.nasa_id);
    // NASA's own material is free of copyright, but the library also holds work by partners and agencies.
    const said = ['title', 'description', 'secondary_creator', 'photographer', 'rights', 'center'].map((key) => text(item[key])).join(' ');
    if (!id || item.media_type !== kind || /copyright|\u00a9|all rights reserved|creative commons|\bCC[ -]BY|used with permission/i.test(said) || PARTNERS.test(`${text(item.photographer)} ${text(item.secondary_creator)}`)) return [];
    const links = list(found.links).map((one) => ({ url: plainHttps(secure(text(one.href)))?.href ?? link(one.href), width: number(one.width), height: number(one.height), bytes: number(one.size) })).filter(({ url }) => /\.(jpe?g|png)$/i.test(url));
    const common = {
      id, source: 'nasa', kind, title: tidy(text(item.title), 120) || 'NASA', author: tidy(text(item.photographer) || text(item.secondary_creator) || (text(item.center) ? `NASA/${text(item.center)}` : 'NASA'), 120),
      license: 'Public domain', mustCredit: true, page: `https://images.nasa.gov/details/${encodeURIComponent(id)}`,
    } as const;
    if (kind === 'video') {
      const still = links.find(({ url }) => /~medium\./.test(url)) ?? links.find(({ url }) => /~(small|large|thumb)\./.test(url)), collection = link(found.href);
      return still && collection ? [{ files: [collection], picture: { ...common, thumb: still.url, width: 0, height: 0 } }] : [];
    }
    const sample = links.find(({ url, width, height }) => width && height && /~(thumb|small)\./.test(url));
    const files = links.filter(({ width, height, bytes }) => width && height && width * height <= MAX_PIXELS && bytes <= MAX_BYTES
      // Some originals lie on their side: their numbers ignore the turn that the smaller versions already have.
      && !(sample && Math.abs(Math.log((width / height) * (sample.height / sample.width))) > 0.05)).sort((a, b) => b.width * b.height - a.width * a.height);
    const best = files[0];
    return best ? [{ files: [best.url], picture: { ...common, thumb: (files.findLast((file) => file.width >= 320) ?? best).url, width: best.width, height: best.height } }] : [];
  }),
  async complete({ picture, files: [collection] }, get, wanted) {
    if (picture.kind === 'image') return { picture, files: [collection] };
    const facts = entry(await get(inFolder(collection, 'metadata.json')));
    let width = number(facts['QuickTime:ImageWidth']), height = number(facts['QuickTime:ImageHeight']);
    if (Math.abs(Number(facts['Composite:Rotation']) || 0) % 180 === 90) [width, height] = [height, width];
    // The version called "large" is never more than full HD.
    const scale = Math.min(1, 1920 / Math.max(width, height, 1), 1080 / Math.min(width || 1, height || 1));
    const whole = { ...picture, width: Math.round(width * scale), height: Math.round(height * scale), duration: Math.round(secondsIn(text(facts['QuickTime:Duration'])) * 10) / 10 };
    if (wanted === 'details') return { picture: whole, files: [collection] };
    const listing = await get(inFolder(collection, 'collection.json')), names = (Array.isArray(listing) ? listing : []).map(text);
    const files = ['large', 'medium'].flatMap((size) => { const name = names.find((address) => address.endsWith(`~${size}.mp4`)); return name ? [inFolder(collection, name.slice(name.lastIndexOf('/') + 1))] : []; });
    return files.length ? { picture: whole, files } : null;
  },
  holds: (url) => url.hostname === 'images-assets.nasa.gov',
};
