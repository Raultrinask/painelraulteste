import { create } from "zustand";
import { normalizeMenu } from "../config/menu.mjs";
const key = "raul_menu_v1";
let initial;
try { initial = JSON.parse(localStorage.getItem(key)); } catch {}
export const toggle = (list, id) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
export const useMenu = create(set => ({
  prefs: normalizeMenu(initial),
  save(input) {
    const prefs = normalizeMenu(input);
    try { localStorage.setItem(key, JSON.stringify(prefs)); } catch {}
    set({ prefs });
  },
}));
