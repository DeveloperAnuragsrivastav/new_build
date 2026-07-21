import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { useAppStore, ToastMessage } from '@/store/useAppStore';

const toastIcons = {
  success: <CheckCircle2 className="h-5 w-5 text-live" />,
  error: <AlertCircle className="h-5 w-5 text-warn" />,
  warning: <AlertTriangle className="h-5 w-5 text-gold-deep" />,
  info: <Info className="h-5 w-5 text-navy-dim" />,
};

interface ToastItemProps {
  toast: ToastMessage;
}

const ToastItem: React.FC<ToastItemProps> = ({ toast }) => {
  const removeToast = useAppStore((state) => state.removeToast);

  useEffect(() => {
    const timer = setTimeout(() => {
      removeToast(toast.id);
    }, 4000);
    return () => clearTimeout(timer);
  }, [toast.id, removeToast]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.95 }}
      transition={{ duration: 0.2 }}
      className="flex w-80 items-start gap-3 rounded-lg border border-border bg-white p-4 shadow-lg"
    >
      <div className="mt-0.5 shrink-0">{toastIcons[toast.type]}</div>
      <div className="flex-1">
        <h4 className="text-sm font-semibold text-navy">{toast.title}</h4>
        {toast.message && <p className="mt-0.5 text-xs text-navy-dim">{toast.message}</p>}
      </div>
      <button
        onClick={() => removeToast(toast.id)}
        className="text-navy-faint hover:text-navy transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </motion.div>
  );
};

export const ToastContainer: React.FC = () => {
  const toasts = useAppStore((state) => state.toasts);

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 pointer-events-auto">
      <AnimatePresence>
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} />
        ))}
      </AnimatePresence>
    </div>
  );
};
