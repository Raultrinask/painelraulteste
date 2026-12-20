import { create } from "zustand";

let nextId = 1;
const timers = new Map();

export const useToastStore = create((set) => ({
  toasts: [],
  pushToast: ({ type = "info", title = "", message = "", durationMs = 4200 }) => {
    const id = nextId++;
    const toast = { id, type, title, message };
    set((state) => {
      const next = [...state.toasts, toast];
      while (next.length > 3) {
        const dropped = next.shift();
        const t = timers.get(dropped.id);
        if (t) {
          clearTimeout(t);
          timers.delete(dropped.id);
        }
      }
      return { toasts: next };
    });
    if (durationMs > 0) {
      const t = setTimeout(() => {
        timers.delete(id);
        set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
      }, durationMs);
      timers.set(id, t);
    }
    return id;
  },
  dismissToast: (id) => {
    const t = timers.get(id);
    if (t) {
      clearTimeout(t);
      timers.delete(id);
    }
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
  },
}));

export const pushToast = (opts) => useToastStore.getState().pushToast(opts);
