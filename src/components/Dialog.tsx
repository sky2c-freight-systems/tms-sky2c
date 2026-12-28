"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

const WIDTH = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" } as const;

export default function Dialog({
  title,
  subtitle,
  onClose,
  locked = false,
  size = "md",
  header,
  footer,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  locked?: boolean;
  size?: keyof typeof WIDTH;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !locked && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [locked, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-3 backdrop-blur-[1px] sm:p-6" onClick={() => !locked && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[92vh] w-full ${WIDTH[size]} flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white text-sm shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-zinc-200 px-5 pb-3 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={locked}
              className="-mr-1 rounded-md p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {header && <div className="mt-3">{header}</div>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
