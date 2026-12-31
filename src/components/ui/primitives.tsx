"use client";

import * as React from "react";
import { Award, X, ChevronDown, Check, Search, Loader2 } from "lucide-react";
import {
  cn,
  getDataSourceMeta,
  getPlatformMeta,
  getStatusMeta,
} from "@/lib/utils";
import type {
  DataSource,
  GameStatus,
  PlatformSlug,
  TrophyTier,
} from "@/types/gamevault";

export function Button({
  className,
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}) {
  const variants = {
    primary:
      "bg-[var(--text)] text-[var(--bg)] hover:opacity-90 border border-transparent shadow-xs",
    secondary:
      "bg-[var(--surface-subtle)] text-[var(--text)] hover:bg-[var(--surface-hover)] border border-[var(--border)]",
    outline:
      "bg-transparent text-[var(--text)] hover:bg-[var(--surface-subtle)] border border-[var(--border)]",
    ghost:
      "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-subtle)] border border-transparent",
    danger:
      "bg-[var(--danger)] text-white hover:opacity-90 border border-transparent",
  };
  const sizes = {
    sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
    md: "h-9.5 px-4 text-sm rounded-xl gap-2",
    lg: "h-11 px-5 text-sm rounded-xl gap-2",
    icon: "h-9 w-9 rounded-xl justify-center",
  };

  return (
    <button
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("gv-card p-5", className)} {...props}>
      {children}
    </div>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25 focus:border-[var(--accent)] transition",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25 focus:border-[var(--accent)] transition resize-none",
        className
      )}
      {...props}
    />
  );
}

type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
};

export function Select({
  className,
  children,
  value,
  defaultValue,
  onChange,
  "aria-label": ariaLabel,
  disabled,
  name,
  id,
}: SelectProps) {
  const options = React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement<React.OptionHTMLAttributes<HTMLOptionElement>>(child)) return [];
    return [{ value: String(child.props.value ?? child.props.children ?? ""), label: child.props.children, disabled: child.props.disabled }];
  });
  const [internalValue, setInternalValue] = React.useState(String(defaultValue ?? options[0]?.value ?? ""));
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const optionRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const selectedValue = String(value ?? internalValue);
  const selected = options.find((option) => option.value === selectedValue) ?? options[0];
  const searchable = options.length > 7;
  const visibleOptions = options.filter((option) =>
    !searchable || String(option.label ?? "").toLowerCase().includes(search.toLowerCase())
  );

  const closeAndRestoreFocus = React.useCallback(() => {
    setOpen(false);
    setSearch("");
    triggerRef.current?.focus();
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeAndRestoreFocus();
      }
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, closeAndRestoreFocus]);

  const choose = (nextValue: string) => {
    setInternalValue(nextValue);
    onChange?.({ target: { value: nextValue, name: name ?? "" } } as React.ChangeEvent<HTMLSelectElement>);
    closeAndRestoreFocus();
  };

  const handleOptionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      optionRefs.current[(index + 1) % visibleOptions.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      optionRefs.current[(index - 1 + visibleOptions.length) % visibleOptions.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      optionRefs.current[visibleOptions.length - 1]?.focus();
    }
  };

  return (
    <div ref={rootRef} className={cn("gv-select-root relative inline-block min-w-[150px] max-w-full", className?.includes("w-full") && "w-full")}>
      <input type="hidden" name={name} value={selectedValue} />
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            window.requestAnimationFrame(() => optionRefs.current[0]?.focus());
          }
        }}
        className={cn(
          "gv-select-trigger flex h-10 w-full items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-left text-sm text-[var(--text)] shadow-sm transition-all hover:border-[var(--accent)]/50 hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/25 disabled:cursor-not-allowed disabled:opacity-50",
          open && "!border-[var(--accent)] ring-2 ring-[var(--accent)]/15",
          className
        )}
      >
        <span className="min-w-0 truncate">{selected?.label ?? "Choose an option"}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200", open && "rotate-180 text-[var(--accent)]")} />
      </button>
      {open && (
        <div className="gv-select-menu absolute left-0 top-[calc(100%+8px)] z-[80] w-full min-w-[220px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl shadow-black/15 animate-in fade-in slide-in-from-top-1 duration-150">
          {searchable && (
            <div className="relative px-1 pb-1.5">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find an option..." className="h-9 w-full rounded-xl bg-[var(--surface-subtle)] pl-8 pr-3 text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]" />
            </div>
          )}
          <div role="listbox" aria-label={ariaLabel ?? "Options"} className="max-h-64 overflow-y-auto">
            {visibleOptions.map((option, index) => {
              const active = option.value === selectedValue;
              return (
                <button ref={(el) => { optionRefs.current[index] = el; }} key={option.value} type="button" role="option" aria-selected={active} disabled={option.disabled} onClick={() => choose(option.value)} onKeyDown={(event) => handleOptionKeyDown(event, index)} className={cn("flex min-h-10 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm transition-colors hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)] disabled:opacity-40", active ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "text-[var(--text)]")}>
                  <span className="truncate">{option.label}</span>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
            {visibleOptions.length === 0 && <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">No matching options</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function PlatformBadge({
  slug,
  compact = false,
  overlay = false,
}: {
  slug: PlatformSlug;
  compact?: boolean;
  overlay?: boolean;
}) {
  const meta = getPlatformMeta(slug);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap",
        overlay
          ? "bg-white/92 text-stone-900 border-black/10 shadow-sm backdrop-blur-sm dark:bg-stone-950/88 dark:text-white dark:border-white/15"
          : meta.badgeClass
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full shrink-0"
        style={{ backgroundColor: meta.dotColor }}
      />
      {compact ? meta.shortName : meta.name}
    </span>
  );
}

export function SourceBadge({
  source,
  short = true,
}: {
  source: DataSource;
  short?: boolean;
}) {
  const meta = getDataSourceMeta(source);
  return (
    <span
      title={meta.description}
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        meta.className
      )}
    >
      {short ? meta.shortLabel : meta.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: GameStatus }) {
  const meta = getStatusMeta(status);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        meta.className
      )}
    >
      {meta.label}
    </span>
  );
}

export function TrophyTierBadge({ tier }: { tier: TrophyTier }) {
  const styles: Record<TrophyTier, string> = {
    platinum: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
    gold: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    silver: "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600",
    bronze: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize",
        styles[tier]
      )}
    >
      <Award className="h-3 w-3" />
      {tier}
    </span>
  );
}

export function CoverArt({
  src,
  title,
  className,
}: {
  src: string | null;
  title: string;
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);

  if (!src || failed) {
    return (
      <div
        className={cn(
          "relative flex aspect-[3/4] w-full flex-col justify-end overflow-hidden rounded-xl bg-gradient-to-br from-stone-800 to-stone-950 p-4 text-white",
          className
        )}
      >
        <span className="text-sm font-bold tracking-tight line-clamp-2">
          {title}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]/60",
        className
      )}
    >
      <img
        src={src}
        alt={title}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        loading="lazy"
      />
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text)]">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = "max-w-xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const getFocusable = () =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((el) => el.offsetParent !== null);

    const frame = window.requestAnimationFrame(() => {
      const focusable = getFocusable();
      (focusable[0] ?? dialogRef.current)?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const focusable = getFocusable();
        if (focusable.length === 0) {
          e.preventDefault();
          dialogRef.current?.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) {
          e.preventDefault();
          dialogRef.current?.focus();
          return;
        }
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          "gv-card bg-[var(--surface-elevated)] w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl focus:outline-none",
          maxWidth
        )}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[var(--text)]">
              {title}
            </h2>
            {description && (
              <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                {description}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-xl bg-[var(--surface-subtle)]",
        className
      )}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="gv-card flex flex-col items-center justify-center py-14 px-6 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] text-[var(--text-muted)]">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[var(--text)]">{title}</h3>
      <p className="mt-1 text-sm text-[var(--text-secondary)] max-w-sm">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
