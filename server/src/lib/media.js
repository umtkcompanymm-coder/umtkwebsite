// Shared media URL helpers — uploads are stored as uploads/<kind>/<filename>,
// so the API always returns a full /uploads/<kind>/<filename> path in `url`.
// (Fix for the media URL bug: client used to get a bare filename and built
//  `/uploads/<filename>` which 404'd because the kind folder is missing.)

/**
 * Add a full `url` to a single media row (photo/video/document).
 * @param {Record<string, any>|undefined} m
 * @returns {Record<string, any>|undefined}
 */
export function withUrl(m) {
  if (!m) return m;
  const { data, ...rest } = m;
  // `data` (DB base64) ကို response မှ ဖယ်သည် — client က URL သာသုံး၍ payload မကြီးစေရန်
  return { ...rest, url: `/uploads/${m.kind}/${m.filename}` };
}

/**
 * Map an array of media rows to include full `url`s.
 * @param {Array<Record<string, any>>} rows
 * @returns {Array<Record<string, any>>}
 */
export function withUrlAll(rows) {
  return rows.map(withUrl);
}

/**
 * SQL fragment for a `photos` array column — returns full /uploads/photo/<file>
 * paths instead of bare filenames.
 * @param {string} alias — table alias (e.g. 'm' for property_media, 'tm' for transaction_media)
 * @param {boolean} hasCover — whether the table has an `is_cover` column (transaction_media does not)
 */
export const PHOTOS_COL = (alias, hasCover = true) =>
  hasCover
    ? `COALESCE(ARRAY_AGG('/uploads/photo/' || ${alias}.filename ORDER BY ${alias}.is_cover DESC, ${alias}.id), '{}')`
    : `COALESCE(ARRAY_AGG('/uploads/photo/' || ${alias}.filename ORDER BY ${alias}.id), '{}')`;

/**
 * SQL fragment for the cover photo's object-position ("x% y%") — returns the
 * same photo that `photos` puts first (cover, else first photo), or NULL.
 * Used by cards/grids so the adjustable cover focal point applies everywhere.
 */
export const COVER_POS_COL = (alias = 'm') =>
  `(SELECT ${alias}.cover_pos FROM property_media ${alias}
    WHERE ${alias}.property_id = p.id AND ${alias}.kind = 'photo'
    ORDER BY ${alias}.is_cover DESC, ${alias}.id LIMIT 1)`;

/**
 * SQL fragment for the cover photo's reframe zoom (1 = မူလ · 1–3) — `cover_pos`
 * နှင့် တွဲသုံးသည်: object-position + transform: scale(cover_zoom) ဖြင့်
 * cards/hero များတွင် admin ချိန်ထားသည့် ဘောင်အတိုင်း ပြရန်။
 * `cover_pos` နှင့် တူညီသည့် ပုံ (cover, else first photo) ကို ရွေးသည်။
 */
export const COVER_ZOOM_COL = (alias = 'm') =>
  `(SELECT ${alias}.cover_zoom FROM property_media ${alias}
    WHERE ${alias}.property_id = p.id AND ${alias}.kind = 'photo'
    ORDER BY ${alias}.is_cover DESC, ${alias}.id LIMIT 1)`;
