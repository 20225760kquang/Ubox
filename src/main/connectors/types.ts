/** Every platform in scope; also a service's recipe id. Details live in `recipes.ts`. */
export const SOURCES = [
  'facebook',
  'instagram',
  'threads',
  'linkedin',
  'gmail',
  'outlook',
  'zalo',
  'messenger',
  'telegram',
  'discord',
  'teams',
  'slack',
  'custom'
] as const
export type Source = (typeof SOURCES)[number]
