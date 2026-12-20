import React from "react";
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from "lucide-react";
import { useToastStore } from "../store/toastStore.js";

const META = {
  success: { icon: CheckCircle2, cls: "sem-toast-ok" },
  warning: { icon: AlertTriangle, cls: "sem-toast-warn" },
  error: { icon: AlertCircle, cls: "sem-toast-err" },
  info: { icon: Info, cls: "sem-toast-info" },
};

export default function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <div className="toast-host" aria-live="polite" aria-relevant="additions">
      {toasts.map((toast) => {
        const { icon: Icon, cls } = META[toast.type] || META.info;
        return (
          <div key={toast.id} role="status" className={`toast-item ${cls}`}>
            <Icon size={15} className="toast-icon shrink-0" />
            <div className="min-w-0 flex-1">
              {toast.title && <div className="toast-title">{toast.title}</div>}
              {toast.message && <div className="toast-msg">{toast.message}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Fechar notificação"
              className="toast-close"
            >
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
