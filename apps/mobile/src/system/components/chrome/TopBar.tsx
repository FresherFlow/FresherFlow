import React from 'react';
import { Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import ChevronLeft from 'lucide-react-native/dist/esm/icons/chevron-left';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/contexts/ThemeContext';
import { theme } from '@/theme';
import { mScale, SPACING } from '../../constants/dimensions';

export interface TopBarProps {
  title?: string;
  subtitle?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  onBack?: () => void;
  showBack?: boolean;
  /**
   * Apply the top safe-area inset inside TopBar. Defaults to false to match
   * PremiumHeader, which relies on Screen (safe=true) for the inset. Pass
   * true only when TopBar is used on a safe=false / edge-to-edge surface.
   */
  withSafeAreaInset?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Slim 48dp chrome bar. Variants are prop combinations:
 * - home:    title/leftSlot (wordmark) + rightSlot
 * - detail:  showBack + rightSlot
 * - stacked: showBack + title (+ rightSlot)
 */
export const TopBar: React.FC<TopBarProps> = ({
  title,
  subtitle,
  leftSlot,
  rightSlot,
  onBack,
  showBack = false,
  withSafeAreaInset = false,
  style,
}) => {
  const { currentTheme } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    navigation.goBack();
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: currentTheme.colors.background,
          borderBottomColor: currentTheme.colors.borderHairline,
          paddingTop: withSafeAreaInset ? insets.top : 0,
        },
        style,
      ]}
    >
      <View style={styles.row}>
        {showBack && (
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            style={styles.backButton}
          >
            <ChevronLeft size={24} color={currentTheme.colors.text} />
          </Pressable>
        )}
        {leftSlot ? <View style={styles.slot}>{leftSlot}</View> : null}
        <View style={styles.titleBlock}>
          {title ? (
            <Text
              numberOfLines={1}
              style={[styles.title, { color: currentTheme.colors.text }]}
            >
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[styles.subtitle, { color: currentTheme.colors.textMuted }]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {rightSlot ? <View style={styles.slot}>{rightSlot}</View> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: mScale(theme.layout.headerHeight),
    gap: SPACING.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    marginLeft: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slot: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: mScale(20),
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: mScale(26),
  },
  subtitle: {
    fontSize: mScale(12),
    fontWeight: '600',
    marginTop: 2,
  },
});
