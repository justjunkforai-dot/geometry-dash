import { at, link, list, number, plainHttps, query, text, tidy, type Library } from './common.ts';

const LICENSES: Record<string, string> = { cc0: 'CC0', pdm: 'Public domain', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const FLICKR = /^([\w-]+\.)?staticflickr\.com$/;

export const openverse: Library = {
  name: 'Openverse', url: 'https://api.openverse.org', kinds: ['image'], id: /^[\da-f-]{36}$/, open: true,
  // Without an account there are 20 pictures a page and 12 pages. Wikimedia has its own search.
  search: (q, { page, shape }) => (page > 12 ? null : query('/v1/images/', { q, page, page_size: 20, license: Object.keys(LICENSES).join(','), aspect_ratio: shape, size: 'large', excluded_source: 'wikimedia' })),
  find: (id) => `/v1/images/${id}/`,
  read: (body, kind, base) => list(at(body, 'results') ?? [body]).flatMap((image) => {
    const id = text(image.id), code = text(image.license).toLowerCase(), license = LICENSES[code];
    if (!/^[\da-f-]{36}$/.test(id) || !license || image.mature === true || /^(svg|gif|tiff?)$/i.test(text(image.filetype))) return [];
    const own = `${base}/v1/images/${id}/thumb/`, direct = plainHttps(text(image.url)), credit = license.startsWith('CC BY');
    return [{
      // Pictures come from hundreds of sites. Flickr holds most of them, and Openverse passes on the others at full size.
      files: [direct && FLICKR.test(direct.hostname) ? direct.href : `${own}?full_size=true&compressed=false`],
      picture: {
        id, source: 'openverse', kind, title: tidy(text(image.title), 120) || 'Photo', thumb: own, width: number(image.width), height: number(image.height), author: tidy(text(image.creator), 120) || 'Unknown',
        license: credit && text(image.license_version) ? `${license} ${text(image.license_version)}` : license, mustCredit: credit, page: link(image.foreign_landing_url),
      },
    }];
  }),
  holds: (url) => FLICKR.test(url.hostname) || (url.hostname === 'api.openverse.org' && /^\/v1\/images\/[\da-f-]{36}\/thumb\/$/.test(url.pathname)),
};
