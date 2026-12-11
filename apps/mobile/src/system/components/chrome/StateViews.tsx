import React from 'react';
import { Pressable, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { MotiView } from 'moti';
import TriangleAlert from 'lucide-react-native/dist/esm/icons/triangle-alert';
import RefreshCw from 'lucide-react-native/dist/esm/icons/refresh-cw';
import { useTheme } from '@/contexts/ThemeContext';
import { alpha } from '@/theme';

export interface SkeletonRowProps {
  style?: StyleProp<ViewStyle>;
}

/**
 * Card skeleton matching the JobCard row geometry (16dp radius/padding,
 * 44dp logo block, title/meta lines, chip row). Pulse follows the existing
 * feed skeleton convention: MotiView opacity 0.4 -> 0.8, 1000ms loop.
 */
export const SkeletonRow: React.FC<SkeletonRowProps> = ({ style }) => {
  const { currentTheme } = useTheme();
  const block = alpha(currentTheme.colors.text, 0.06);
  const blockSoft = alpha(currentTheme.colors.text, 0.04);

  return (
    <MotiView
      from={{ opacity: 0.4 }}
      animate={{ opacity: 0.8 }}
      transition={{ type: 'timing', duration: 1000, repeat: -1, repeatReverse: true }}
      style={[
        styles.rowCard,
        {
          backgroundColor: currentTheme.colors.surface,
          borderColor: currentTheme.colors.borderHairline,
        },
        style,
      ]}
    >
      <View style={styles.rowHeader}>
        <View style={[styles.logoBlock, { backgroundColor: block }]} />
        <View style={styles.flex}>
          <View style={[styles.line, styles.titleLine, { backgroundColor: block }]} />
          <View style={[styles.line, styles.metaLine, { backgroundColor: blockSoft }]} />
        </View>
      </View>
      <View style={[styles.line, styles.bodyLine, { backgroundColor: blockSoft }]} />
      <View style={[styles.line, styles.bodyLineShort, { backgroundColor: blockSoft }]} />
      <View style={styles.chipRow}>
        <View style={[styles.chipBlock, { backgroundColor: block }]} />
        <View style={[styles.chipBlock, { backgroundColor: blockSoft }]} />
      </View>
    </MotiView>
  );
};

export interface SkeletonShelfProps {
  count?: number;
  style?: StyleProp<ViewStyle>;
}

/** Section header line plus a horizontal shelf of skeleton cards. */
export const SkeletonShelf: React.FC<SkeletonShelfProps> = ({ count = 3, style }) => {
  const { currentTheme } = useTheme();
  const block = alpha(currentTheme.colors.text, 0.06);
  const blockSoft = alpha(currentTheme.colors.text, 0.04);

  return (
    <View style={style}>
      <View style={styles.shelfHeader}>
        <View style={[styles.line, styles.shelfTitleLine, { backgroundColor: block }]} />
        <View style={[styles.line, styles.shelfActionLine, { backgroundColor: blockSoft }]} />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.shelfContent}
      >
        {Array.from({ length: count }, (_, index) => (
          <MotiView
            key={index}
            from={{ opacity: 0.4 }}
            animate={{ opacity: 0.8 }}
            transition={{ type: 'timing', duration: 1000, repeat: -1, repeatReverse: true }}
            style={[
              styles.shelfCard,
              {
                backgroundColor: currentTheme.colors.surface,
                borderColor: currentTheme.colors.borderHairline,
              },
            ]}
          >
            <View style={[styles.logoBlock, { backgroundColor: block }]} />
            <View style={[styles.line, styles.shelfLineWide, { backgroundColor: block }]} />
            <View style={[styles.line, styles.metaLine, { backgroundColor: blockSoft }]} />
            <View style={[styles.line, styles.shelfLineShort, { backgroundColor: blockSoft }]} />
          </MotiView>
        ))}
      </ScrollView>
    </View>
  );
};

export interface MessageStateProps {
  message: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Centered icon + message with an optional retry pill. No spinner-only states. */
export const MessageState: React.FC<MessageStateProps> = ({
  message,
  title,
  onRetry,
  retryLabel = 'Try again',
  style,
}) => {
  const { currentTheme } = useTheme();

  return (
    <View style={[styles.messageContainer, style]}>
      <View
        style={[
          styles.messageIconWrap,
          { backgroundColor: alpha(currentTheme.colors.text, 0.05) },
        ]}
      >
        <TriangleAlert size={28} color={currentTheme.colors.textMuted} />
      </View>
      {title ? (
        <Text style={[styles.messageTitle, { color: currentTheme.colors.text }]}>{title}</Text>
      ) : null}
      <Text
        style={[
          title ? styles.messageBody : styles.messageTitle,
          { color: title ? currentTheme.colors.textMuted : currentTheme.colors.text },
        ]}
      >
        {message}
      </Text>
      {onRetry ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          hitSlop={8}
          style={[
            styles.retryButton,
            { backgroundColor: currentTheme.colors.primary },
          ]}
        >
          <RefreshCw size={16} color={currentTheme.colors.background} />
          <Text
            style={[styles.retryLabel, { color: currentTheme.colors.background }]}
          >
            {retryLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    gap: 8,
  },
  rowCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoBlock: {
    width: 44,
    height: 44,
    borderRadius: 12,
  },
  line: {
    borderRadius: 6,
  },
  titleLine: {
    width: '85%',
    height: 16,
  },
  metaLine: {
    width: '45%',
    height: 12,
  },
  bodyLine: {
    width: '100%',
    height: 12,
    marginTop: 16,
  },
  bodyLineShort: {
    width: '70%',
    height: 12,
    marginTop: 8,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  chipBlock: {
    width: 72,
    height: 24,
    borderRadius: 8,
  },
  shelfHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  shelfTitleLine: {
    width: 120,
    height: 16,
  },
  shelfActionLine: {
    width: 56,
    height: 12,
  },
  shelfContent: {
    paddingHorizontal: 20,
    gap: 12,
  },
  shelfCard: {
    width: 220,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 10,
  },
  shelfLineWide: {
    width: '85%',
    height: 14,
  },
  shelfLineShort: {
    width: '60%',
    height: 12,
  },
  messageContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 32,
    gap: 12,
  },
  messageIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  messageTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  messageBody: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 20,
  },
  retryButton: {
    minHeight: 44,
    borderRadius: 9999,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  retryLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
});
