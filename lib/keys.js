import { normalize } from './parse.js';
export const titleKey = t => normalize(t) || String(t).trim().toLowerCase();
