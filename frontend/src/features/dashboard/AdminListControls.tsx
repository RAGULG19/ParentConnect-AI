import { useEffect, useMemo, useState } from 'react';

export function useAdminList<T>(
  rows: T[],
  search: string,
  getSearchText: (row: T) => string,
  pageSize = 10,
) {
  const [page, setPage] = useState(1);
  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query
      ? rows.filter(row => getSearchText(row).toLocaleLowerCase().includes(query))
      : rows;
  }, [getSearchText, rows, search]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => setPage(1), [search, pageSize]);

  return { rows: pageRows, resultCount: filteredRows.length, page: currentPage, pageCount, setPage };
}

type AdminListControlsProps = {
  label: string;
  search: string;
  onSearchChange: (value: string) => void;
  resultCount: number;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
};

export function AdminListControls({
  label,
  search,
  onSearchChange,
  resultCount,
  page,
  pageCount,
  onPageChange,
}: AdminListControlsProps) {
  return (
    <div className="admin-list-controls">
      <label className="form-field">
        {label}
        <input type="search" value={search} onChange={event => onSearchChange(event.target.value)} />
      </label>
      <div className="form-actions" role="group" aria-label={`${label} results`}>
        <small aria-live="polite">{resultCount} results · Page {page} of {pageCount}</small>
        <button type="button" className="outline-button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          Previous
        </button>
        <button type="button" className="outline-button" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
