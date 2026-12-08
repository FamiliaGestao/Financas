"use client";

import { Fragment, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search } from "lucide-react";

type Props<T> = {
  items: readonly T[];
  label: string;
  renderItem: (item: T) => ReactNode;
  getSearchText?: (item: T) => string;
  getFilterValue?: (item: T) => string;
  filterOptions?: readonly { value: string; label: string }[];
  as?: "div" | "li" | "tr";
  columns?: number;
  defaultSize?: number;
  newestFirst?: boolean;
};

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

export function PaginatedItems<T>({ items, label, renderItem, getSearchText, getFilterValue, filterOptions, as = "div", columns = 1, defaultSize = 6, newestFirst = false }: Props<T>) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [size, setSize] = useState(defaultSize);
  const [requested, setRequested] = useState(1);
  const filtered = items.filter(item => (!getSearchText || normalize(getSearchText(item)).includes(normalize(query.trim()))) && (!filter || getFilterValue?.(item) === filter));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(requested, pages);
  const offset = (page - 1) * size;
  const start = newestFirst ? Math.max(0, total - offset - size) : offset;
  const end = newestFirst ? total - offset : Math.min(total, offset + size);
  const shown = filtered.slice(start, end);
  const numbers = [...new Set([1, page - 1, page, page + 1, pages].filter(n => n >= 1 && n <= pages))].sort((a,b) => a-b);
  const controlClass = "inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--vita-border)] px-2 text-xs font-semibold disabled:opacity-40 hover:bg-[var(--vita-subtle)]";
  const wrap = (node: ReactNode, key: string) => as === "tr" ? <tr key={key}><td colSpan={columns}>{node}</td></tr> : as === "li" ? <li className="list-none" key={key}>{node}</li> : <div key={key}>{node}</div>;
  return (
    <>
      {getSearchText || filterOptions ? wrap(
        <div className="flex flex-wrap items-center gap-2 pb-2">
          {getSearchText ? <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs">
            <Search className="h-4 w-4 shrink-0 text-[var(--vita-text-secondary)]" aria-hidden="true" />
            <input className="min-w-0 flex-1 bg-transparent outline-none" aria-label={`Buscar ${label}`} placeholder="Buscar..." value={query} onChange={e => { setQuery(e.target.value); setRequested(1); }} />
          </label> : null}
          {filterOptions ? <select aria-label={`Filtrar ${label}`} className="rounded-lg border border-[var(--vita-border)] bg-[var(--vita-surface)] px-3 py-2 text-xs" value={filter} onChange={e => { setFilter(e.target.value); setRequested(1); }}>
            <option value="">Todos os status / prioridades</option>
            {filterOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select> : null}
        </div>, "search") : null}
      {shown.length === 0 && items.length > 0 ? wrap(<p className="py-3 text-sm text-[var(--vita-text-secondary)]">Nenhum resultado para os filtros selecionados.</p>, "empty") : null}
      {shown.map((item, i) => <Fragment key={(item as { id?: string }).id ?? start + i}>{renderItem(item)}</Fragment>)}
      {items.length > defaultSize || query || filter ? wrap(
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--vita-border)] pt-3 text-xs text-[var(--vita-text-secondary)]" role="group" aria-label={`Paginação de ${label}`}>
          <span aria-live="polite">{total ? `${start + 1}–${end} de ${total}` : "0 resultados"}</span>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={controlClass} aria-label={`Primeira página de ${label}`} disabled={page === 1} onClick={() => setRequested(1)}><ChevronsLeft className="h-4 w-4" /></button>
            <button type="button" className={controlClass} aria-label={`Página anterior de ${label}`} disabled={page === 1} onClick={() => setRequested(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
            {numbers.map((n,i) => <Fragment key={n}>{i > 0 && n - numbers[i-1]! > 1 ? <span className="px-1">…</span> : null}<button type="button" className={`${controlClass} ${page === n ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]" : ""}`} aria-label={`Página ${n} de ${label}`} aria-current={page === n ? "page" : undefined} onClick={() => setRequested(n)}>{n}</button></Fragment>)}
            <button type="button" className={controlClass} aria-label={`Próxima página de ${label}`} disabled={page === pages} onClick={() => setRequested(page + 1)}><ChevronRight className="h-4 w-4" /></button>
            <button type="button" className={controlClass} aria-label={`Última página de ${label}`} disabled={page === pages} onClick={() => setRequested(pages)}><ChevronsRight className="h-4 w-4" /></button>
          </div>
          <label className="flex items-center gap-1">Por página <select aria-label={`Itens por página de ${label}`} className="rounded-md border border-[var(--vita-border)] bg-[var(--vita-surface)] p-1" value={size} onChange={e => { setSize(Number(e.target.value)); setRequested(1); }}>{[...new Set([defaultSize, 12, 24, 48])].sort((a,b)=>a-b).map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        </div>, "pager") : null}
    </>
  );
}
