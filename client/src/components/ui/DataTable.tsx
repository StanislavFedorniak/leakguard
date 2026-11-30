/* oxlint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role --
   see DataTable: the roles are lost in some browsers when the display changes. */
import type { ReactNode } from 'react';

export type Column<Row> = {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
};

type DataTableProps<Row> = {
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
};

/**
 * Table that turns into a list of cards on a phone. The roles are explicit because browsers drop
 * them from elements that are not displayed as a table.
 */
export function DataTable<Row>({ caption, columns, rows, rowKey }: DataTableProps<Row>) {
  return (
    <table role="table" className="block w-full text-left text-sm sm:table">
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
        <tr role="row">
          {columns.map(({ key, header }) => (
            <th
              key={key}
              role="columnheader"
              scope="col"
              className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300"
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="flex flex-col gap-3 sm:table-row-group">
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            role="row"
            className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:table-row dark:border-slate-800 dark:bg-slate-900"
          >
            {columns.map(({ key, header, render }) => (
              <td
                key={key}
                role="cell"
                className="flex items-start justify-between gap-3 sm:table-cell sm:border-t sm:border-slate-200 sm:px-3 sm:py-3 sm:align-middle dark:sm:border-slate-800"
              >
                <span
                  aria-hidden="true"
                  className="shrink-0 text-slate-600 sm:hidden dark:text-slate-300"
                >
                  {header}
                </span>
                <div className="min-w-0 text-right break-words sm:text-left">{render(row)}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
