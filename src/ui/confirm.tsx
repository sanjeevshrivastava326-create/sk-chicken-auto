"use client";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type ConfirmOptions = {
  title: string;
  body: string;
  confirmLabel?: string;
  tone?: "default" | "danger";
};
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };
const Ctx = createContext<(o: ConfirmOptions) => Promise<boolean>>(() =>
  Promise.resolve(false),
);
export const useConfirm = () => useContext(Ctx);

// Designed replacement for window.confirm: a modal alert dialog that states what
// will happen. Esc or Cancel declines; focus starts on Cancel for safety.
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => setPending({ ...o, resolve })),
    [],
  );
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <AnimatePresence>
        {pending && (
          <ConfirmDialog key="confirm" pending={pending} onClose={close} />
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}

function ConfirmDialog({
  pending,
  onClose,
}: {
  pending: Pending;
  onClose: (ok: boolean) => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => previous?.focus?.();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose(false);
    }
    if (e.key === "Tab" && box.current) {
      const f = box.current.querySelectorAll<HTMLElement>("button");
      const first = f[0],
        last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  return (
    <motion.div
      className="overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onMouseDown={() => onClose(false)}
    >
      <motion.div
        ref={box}
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        data-confirm-dialog=""
        initial={{ opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 4, scale: 0.99 }}
        transition={{ type: "spring", stiffness: 520, damping: 40, mass: 0.7 }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div
          className={
            "confirm-icon " + (pending.tone === "danger" ? "danger" : "")
          }
        >
          <AlertTriangle size={18} aria-hidden="true" />
        </div>
        <div>
          <h2 id="confirm-title">{pending.title}</h2>
          <p id="confirm-body">{pending.body}</p>
        </div>
        <div className="confirm-actions">
          <button ref={cancel} type="button" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={pending.tone === "danger" ? "danger" : "primary"}
            data-confirm=""
            onClick={() => onClose(true)}
          >
            {pending.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
