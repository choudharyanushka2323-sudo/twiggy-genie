export type Diet = 'veg'|'jain'|'eggetarian'|'nonveg';
export const ALLERGENS = ['dairy','gluten','soy','peanut','tree_nut','egg','shellfish'];
const ALIAS: Record<string,string[]> = { peanuts:['peanut'], nuts:['peanut','tree_nut'], 'tree nuts':['tree_nut'], eggs:['egg'], milk:['dairy'], wheat:['gluten'], soya:['soy'], prawn:['shellfish'] };
/** Unknown allergens are rejected, never silently ignored. */
export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.flatMap(raw => {
    const a = raw.trim().toLowerCase();
    const hit = ALIAS[a] ?? (ALLERGENS.includes(a) ? [a] : null);
    if (!hit) throw new Error(`Unsupported allergen: ${raw}`);
    return hit;
  }))];
}
export function violation(p: {diet: Diet, allergens: string[]}, d: {veg_type: string, jain_friendly: boolean, allergens: string[]}): string|null {
  const bad = d.allergens.filter(a => p.allergens.includes(a));
  if (bad.length) return `ALLERGEN:${bad.join(',')}`;
  const ok = p.diet === 'nonveg' || d.veg_type === 'veg' && (p.diet !== 'jain' || d.jain_friendly) || p.diet === 'eggetarian' && d.veg_type === 'egg';
  return ok ? null : `DIET:${p.diet}`;
}
export function isOpen(r: {is_open: boolean, open_hours: string}, now = new Date()): boolean {
  const t = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).format(now);
  if (!r.is_open) return false;
  if (process.env.ENFORCE_HOURS !== 'true') return true; // opening hours are opt-in
  const [from, to] = r.open_hours.split('-');
  return from < to ? t >= from && t < to : t >= from || t < to;
}
/** Assumes 20 km/h and straight-line distance. */
export function etaMinutes(prep: number, a: {lat:number,lng:number}, b: {lat:number,lng:number}): number {
  const rad = Math.PI/180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return Math.ceil(prep + 12742*Math.asin(Math.sqrt(h))*3);
}
