/**
 * Shared column-width logic for government vacancy tables.
 *
 * Widths are keyed off the column name: descriptive columns get the most
 * room, narrower label columns less, and everything else defaults to 75.
 * When the summed base widths are narrower than the available width, cells
 * are scaled up to fill it; wider tables keep their base widths and scroll.
 */
export function getColumnWidth(colName: string): number {
  const name = colName.toLowerCase();
  if (name.includes('subject') || name.includes('topic') || name.includes('syllabus') || name.includes('description') || name.includes('paper')) {
    return 180;
  }
  if (name.includes('state') || name.includes('cadre') || name.includes('branch') || name.includes('post') || name.includes('department')) {
    return 120;
  }
  if (name.includes('language') || name.includes('entry') || name.includes('commission') || name.includes('railway') || name.includes('mode')) {
    return 100;
  }
  return 75;
}

/**
 * Build a cell-width getter for a table: base column width scaled up so the
 * columns fill the available width when their total base width is smaller.
 */
export function createTableCellWidthGetter(
  columns: readonly string[],
  availableWidth: number,
): (colName: string) => number {
  const totalColWidth = columns.reduce((sum, col) => sum + getColumnWidth(col), 0);
  const scaleFactor = totalColWidth < availableWidth ? availableWidth / totalColWidth : 1;
  return (colName: string) => getColumnWidth(colName) * scaleFactor;
}
