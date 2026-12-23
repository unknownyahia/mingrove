import { CircleAlert, CircleCheck, Info, LoaderCircle, X } from "lucide-react"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react"
import { ApiError } from "@/lib/client/api"
import { useHydrated } from "@/lib/client/external"

// Shared accessible primitives (MINGROVE section 7, "Client component contracts").

export function Spinner({ label = "Loading" }: { label?: string }) {
    return (
        <span role="status" className="row secondary">
            <LoaderCircle aria-hidden className="spin" size={20} />
            <span>{label}</span>
        </span>
    )
}

export function Notice({ kind = "info", title, children, onDismiss }: { kind?: "info" | "error" | "success" | "warning"; title?: string; children?: ReactNode; onDismiss?: () => void }) {
    const Icon = kind === "error" ? CircleAlert : kind === "success" ? CircleCheck : Info
    return (
        <div className={`notice ${kind}`} role={kind === "error" ? "alert" : "status"}>
            <Icon aria-hidden />
            <div className="grow stack-tight">
                {title && <strong>{title}</strong>}
                {children && <div>{children}</div>}
            </div>
            {onDismiss && (
                <button type="button" className="button ghost icon-only small-button" onClick={onDismiss} aria-label="Dismiss">
                    <X aria-hidden />
                </button>
            )}
        </div>
    )
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
    if (!error) return null
    const api = error instanceof ApiError ? error : null
    return (
        <Notice kind="error" title={api?.userMessage ?? "Something went wrong on our side. Try again."}>
            <div className="row">
                {api?.requestId && <span className="small secondary">Reference {api.requestId.slice(0, 8)}</span>}
                {onRetry && <button type="button" className="button secondary-button small-button" onClick={onRetry}>Try again</button>}
            </div>
        </Notice>
    )
}

export function fieldErrors(error: unknown): Record<string, string> {
    return error instanceof ApiError && error.fields ? error.fields : {}
}

interface FieldProps {
    label: string
    name: string
    value: string
    onChange: (value: string) => void
    type?: string
    hint?: ReactNode
    error?: string
    autoComplete?: string
    required?: boolean
    maxLength?: number
    inputMode?: "numeric" | "text" | "email"
    className?: string
    disabled?: boolean
    placeholder?: string
    autoFocus?: boolean
}

export function TextField(props: FieldProps) {
    const id = useId()
    const hintId = `${id}-hint`
    const errorId = `${id}-error`
    return (
        <div className="field">
            <label htmlFor={id}>{props.label}</label>
            <input
                id={id}
                name={props.name}
                className={`input ${props.className ?? ""}`}
                type={props.type ?? "text"}
                value={props.value}
                onChange={event => props.onChange(event.target.value)}
                autoComplete={props.autoComplete}
                required={props.required}
                maxLength={props.maxLength}
                inputMode={props.inputMode}
                disabled={props.disabled}
                placeholder={props.placeholder}
                autoFocus={props.autoFocus}
                aria-invalid={props.error ? true : undefined}
                aria-describedby={[props.hint ? hintId : null, props.error ? errorId : null].filter(Boolean).join(" ") || undefined}
            />
            {props.hint && <span className="hint" id={hintId}>{props.hint}</span>}
            {props.error && <span className="error" id={errorId}>{props.error}</span>}
        </div>
    )
}

export function codePoints(value: string) {
    return Array.from(value).length
}

export function TextArea(props: FieldProps & { max: number; rows?: number }) {
    const id = useId()
    const count = codePoints(props.value.trim())
    return (
        <div className="field">
            <label htmlFor={id}>{props.label}</label>
            <textarea
                id={id}
                name={props.name}
                className="textarea"
                rows={props.rows ?? 3}
                value={props.value}
                onChange={event => props.onChange(event.target.value)}
                aria-invalid={props.error ? true : undefined}
                aria-describedby={`${id}-count${props.error ? ` ${id}-error` : ""}`}
                placeholder={props.placeholder}
                dir="auto"
                disabled={props.disabled}
            />
            <div className="row-between">
                {props.error ? <span className="error" id={`${id}-error`}>{props.error}</span> : <span>{props.hint}</span>}
                <span id={`${id}-count`} className={`counter ${count > props.max ? "over" : ""}`} aria-live="polite">{count}/{props.max}</span>
            </div>
        </div>
    )
}

export function Button({ children, pending, kind = "primary", className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { pending?: boolean; kind?: "primary" | "secondary" | "ghost" | "danger" | "danger-outline" }) {
    const kindClass = kind === "secondary" ? "secondary-button" : kind === "primary" ? "" : kind
    return (
        <button type="button" {...rest} className={`button ${kindClass} ${className ?? ""}`} disabled={rest.disabled || pending} aria-busy={pending || undefined}>
            {pending && <LoaderCircle aria-hidden className="spin" />}
            {children}
        </button>
    )
}

// Modal dialog with focus trapped inside, Escape to close and focus restored.
export function Dialog({ title, onClose, children, actions, describedBy }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; describedBy?: string }) {
    const titleId = useId()
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null
        const node = ref.current
        const focusable = () => Array.from(node?.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])") ?? []).filter(element => !element.hasAttribute("disabled"))
        focusable()[0]?.focus()
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose()
            if (event.key === "Tab") {
                const items = focusable()
                if (!items.length) return
                const first = items[0]
                const last = items[items.length - 1]
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault()
                    last.focus()
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault()
                    first.focus()
                }
            }
        }
        document.addEventListener("keydown", onKey)
        return () => {
            document.removeEventListener("keydown", onKey)
            previous?.focus()
        }
    }, [onClose])
    return (
        <div className="dialog-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={describedBy} ref={ref}>
                <h2 id={titleId}>{title}</h2>
                {children}
                {actions && <div className="dialog-actions">{actions}</div>}
            </div>
        </div>
    )
}

export function ConfirmDialog({ title, body, confirmLabel, danger, pending, error, onConfirm, onCancel }: { title: string; body: ReactNode; confirmLabel: string; danger?: boolean; pending?: boolean; error?: unknown; onConfirm: () => void; onCancel: () => void }) {
    const bodyId = useId()
    return (
        <Dialog title={title} onClose={onCancel} describedBy={bodyId} actions={(
            <>
                <Button kind="secondary" onClick={onCancel}>Cancel</Button>
                <Button kind={danger ? "danger" : "primary"} pending={pending} onClick={onConfirm}>{confirmLabel}</Button>
            </>
        )}>
            <div id={bodyId}>{body}</div>
            <ErrorNotice error={error} />
        </Dialog>
    )
}

// Menu button with arrow-key navigation and Escape.
export function Menu({ label, icon, children }: { label: string; icon: ReactNode; children: (close: () => void) => ReactNode }) {
    const [open, setOpen] = useState(false)
    const ref = useRef<HTMLDivElement>(null)
    const menuId = useId()
    useEffect(() => {
        if (!open) return
        const items = () => Array.from(ref.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? [])
        items()[0]?.focus()
        const onKey = (event: KeyboardEvent) => {
            const list = items()
            const index = list.indexOf(document.activeElement as HTMLElement)
            if (event.key === "Escape") setOpen(false)
            if (event.key === "ArrowDown") {
                event.preventDefault()
                list[(index + 1) % list.length]?.focus()
            }
            if (event.key === "ArrowUp") {
                event.preventDefault()
                list[(index - 1 + list.length) % list.length]?.focus()
            }
        }
        const onClick = (event: MouseEvent) => {
            if (!ref.current?.contains(event.target as Node)) setOpen(false)
        }
        document.addEventListener("keydown", onKey)
        document.addEventListener("mousedown", onClick)
        return () => {
            document.removeEventListener("keydown", onKey)
            document.removeEventListener("mousedown", onClick)
        }
    }, [open])
    return (
        <div className="menu" ref={ref}>
            <button type="button" className="action" aria-haspopup="menu" aria-expanded={open} aria-controls={menuId} aria-label={label} onClick={() => setOpen(value => !value)}>
                {icon}
            </button>
            {open && <div className="menu-list" role="menu" id={menuId}>{children(() => setOpen(false))}</div>}
        </div>
    )
}

export function MenuItem({ children, onSelect, danger }: { children: ReactNode; onSelect: () => void; danger?: boolean }) {
    return <button type="button" role="menuitem" className={`menu-item ${danger ? "danger-item" : ""}`} onClick={onSelect}>{children}</button>
}

// Initials fall back to one of four tints chosen from the name, so the same
// person always gets the same colour; the viewer's own avatar is solid.
function toneOf(name: string) {
    let hash = 0
    for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
    return (hash % 4) + 1
}

export function Avatar({ name, src, size, self = false }: { name: string; src?: string | null; size?: "small" | "large"; self?: boolean }) {
    const px = size === "large" ? 104 : size === "small" ? 38 : 46
    const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?"
    return (
        <span className={`avatar ${size ?? ""} ${src ? "" : self ? "self" : `tone-${toneOf(name)}`}`} aria-hidden>
            {src ? <img src={src} alt="" width={px} height={px} /> : initial}
        </span>
    )
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

export function timeAgo(iso: string) {
    const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000)
    const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3600], ["minute", 60]]
    for (const [unit, size] of units) if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
    return "just now"
}

export function Time({ iso }: { iso: string }) {
    // The server renders the date; the browser shows relative time in its locale.
    const hydrated = useHydrated()
    return <time dateTime={iso} title={hydrated ? new Date(iso).toLocaleString() : undefined}>{hydrated ? timeAgo(iso) : iso.slice(0, 10)}</time>
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
    return (
        <div className="empty">
            {icon}
            <strong>{title}</strong>
            {children}
        </div>
    )
}

export function LoadMore({ hasMore, pending, onLoad }: { hasMore: boolean; pending: boolean; onLoad: () => void }) {
    if (!hasMore) return null
    return (
        <div className="row-between">
            <span />
            <Button kind="secondary" pending={pending} onClick={onLoad}>Load more</Button>
            <span />
        </div>
    )
}

// ------------------------------------------------------------------ toasts

interface Toast {
    id: number
    kind: "success" | "error" | "info"
    text: string
}

const ToastContext = createContext<(kind: Toast["kind"], text: string) => void>(() => undefined)

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([])
    const push = useCallback((kind: Toast["kind"], text: string) => {
        const id = Date.now() + Math.random()
        setToasts(list => [...list, { id, kind, text }])
        setTimeout(() => setToasts(list => list.filter(toast => toast.id !== id)), 5000)
    }, [])
    return (
        <ToastContext.Provider value={push}>
            {children}
            <div className="toast-region" aria-live="polite">
                {toasts.map(toast => (
                    <Notice key={toast.id} kind={toast.kind} onDismiss={() => setToasts(list => list.filter(item => item.id !== toast.id))}>{toast.text}</Notice>
                ))}
            </div>
        </ToastContext.Provider>
    )
}

export function useToast() {
    return useContext(ToastContext)
}
