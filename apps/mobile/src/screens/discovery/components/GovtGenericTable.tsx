import React, { memo } from 'react';
import { StyleSheet, Text, View, ScrollView, Dimensions } from 'react-native';
import { useTheme } from '@/contexts/ThemeContext';
import { alpha } from '@/theme';
import { Section } from '@/system/layout/Layout';
import { SurfaceCard } from '@/system/components/PremiumPrimitives';
import { createTableCellWidthGetter } from './tableWidth';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Mirrors VacancyTableData in GovtVacanciesSection/GovtJobDetailScreen,
// plus the optional title this generic table reads. Callers pass the raw
// JSON field (object or JSON string) as unknown; it is narrowed below.
interface GenericTableData {
  columns: string[];
  rows: unknown[][];
  title?: string;
  notes?: string;
}

interface Props {
  tableDataInput: unknown;
  sectionTitle: string;
}

export const GovtGenericTable: React.FC<Props> = memo(({ tableDataInput, sectionTitle }) => {
  const { currentTheme } = useTheme();

  if (!tableDataInput) return null;
  let parsed: unknown = tableDataInput;
  if (typeof tableDataInput === 'string') {
    try {
      parsed = JSON.parse(tableDataInput);
    } catch {
      return null;
    }
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    !Array.isArray((parsed as { columns?: unknown }).columns) ||
    !Array.isArray((parsed as { rows?: unknown }).rows)
  ) return null;
  const tableData = parsed as GenericTableData;
  const columns = tableData.columns;
  const title = tableData.title || sectionTitle;
  const notes = tableData.notes;

  const availableWidth = SCREEN_WIDTH - 48;
  const getCellWidth = createTableCellWidthGetter(columns, availableWidth);

  return (
    <Section title={title}>
      <SurfaceCard style={{ padding: 4 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={true} directionalLockEnabled={true}>
          <View style={[styles.tableContainer, { minWidth: availableWidth }]}>
            <View style={[styles.tableHeaderRow, { borderBottomColor: currentTheme.colors.border }]}>
              {columns.map((col: string, colIdx: number) => {
                const width = getCellWidth(col);
                return (
                  <View key={`g_col_${colIdx}`} style={[styles.tableHeaderCell, { width }]}>
                    <Text style={[styles.tableHeaderCellText, { color: currentTheme.colors.textMuted }]}>{col}</Text>
                  </View>
                );
              })}
            </View>
            {tableData.rows.map((row, rowIdx: number) => (
              <View key={`g_row_${rowIdx}`} style={[
                styles.tableBodyRow,
                { borderBottomColor: alpha(currentTheme.colors.border, 0.05) },
                rowIdx % 2 === 1 && { backgroundColor: alpha(currentTheme.colors.text, 0.01) }
              ]}>
                {row.map((cell, cellIdx: number) => {
                  const colName = columns[cellIdx] || '';
                  const width = getCellWidth(colName);
                  return (
                    <View key={`g_cell_${rowIdx}_${cellIdx}`} style={[styles.tableBodyCell, { width }]}>
                      <Text style={[styles.tableBodyCellText, { color: currentTheme.colors.text }]}>
                        {cell !== null && cell !== undefined ? String(cell) : '-'}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </SurfaceCard>
      {notes ? (
        <Text style={{ fontSize: 12, fontStyle: 'italic', color: currentTheme.colors.textMuted, marginTop: 6 }}>
          Note: {notes}
        </Text>
      ) : null}
    </Section>
  );
});

const styles = StyleSheet.create({
  tableContainer: {
    flexDirection: 'column',
    minWidth: '100%',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    borderBottomWidth: 1.5,
    paddingVertical: 10,
  },
  tableHeaderCell: {
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tableHeaderCellText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tableBodyRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingVertical: 12,
  },
  tableBodyCell: {
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tableBodyCellText: {
    fontSize: 12,
    lineHeight: 16,
  },
});
