import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Landmark from 'lucide-react-native/dist/esm/icons/landmark';
import {
  BottomSheetBackdrop,
  BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetView,
} from '@gorhom/bottom-sheet';
import { useTheme } from '@/contexts/ThemeContext';
import { useSectorStore } from '@/store/useSectorStore';
import { JobSector } from '@/utils/storage/scopedKeys';
import { alpha } from '@/theme';
import { mScale, RADIUS, SPACING } from '../../constants/dimensions';

export interface SectorSheetRef {
  present: () => void;
  dismiss: () => void;
}

interface Props {
  onClose?: () => void;
}

const SECTOR_OPTIONS: {
  id: JobSector;
  label: string;
  description: string;
  Icon: React.ElementType;
}[] = [
  {
    id: 'PRIVATE',
    label: 'Private Jobs',
    description: 'Tech, startups, internships and walk-ins',
    Icon: Briefcase,
  },
  {
    id: 'GOVERNMENT',
    label: 'Government Exams',
    description: 'SSC, UPSC, banking, defence, railways and PSC',
    Icon: Landmark,
  },
];

/**
 * Sector picker (Private / Government) opened from the Home sector chip.
 * Follows the TrackerStatusSheet conventions: BottomSheetModal ref driven
 * via present/dismiss, backdrop tap-to-dismiss, hardware-back handling,
 * Medium haptic on option press. Confirm dismisses the sheet and applies
 * the staged selection through useSectorStore.setSector on dismiss (which
 * persists the choice, reconfigures the API client and swaps the feed
 * variant via FeedRouter).
 */
export const SectorSheet = forwardRef<SectorSheetRef, Props>(({ onClose }, ref) => {
  const { currentTheme } = useTheme();
  const sector = useSectorStore((s) => s.sector);
  const setSector = useSectorStore((s) => s.setSector);
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [selectedSector, setSelectedSector] = useState<JobSector>('PRIVATE');
  // Sector chosen via Confirm, applied on dismiss (see handleDismiss):
  // applying first would remount the feed through FeedRouter while the
  // sheet is still animating closed.
  const pendingSector = useRef<JobSector | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  // ~340dp of content: 42% on guideline-height devices, growing on short
  // screens so the Confirm button is never clipped by the snap point.
  const snapPoints = useMemo(() => {
    const percent = Math.min(58, Math.max(42, (340 / windowHeight) * 100));
    return [`${percent}%`];
  }, [windowHeight]);

  const handleSheetChange = useCallback((index: number) => {
    setIsVisible(index >= 0);
  }, []);

  React.useEffect(() => {
    const handleBackPress = () => {
      if (isVisible) {
        bottomSheetModalRef.current?.dismiss();
        return true;
      }
      return false;
    };

    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    return () => subscription.remove();
  }, [isVisible]);

  useImperativeHandle(ref, () => ({
    present: () => {
      // Stage from the persisted sector each time the sheet opens, so a
      // cancelled pick never leaks into the next presentation.
      setSelectedSector(useSectorStore.getState().sector ?? 'PRIVATE');
      bottomSheetModalRef.current?.present();
    },
    dismiss: () => bottomSheetModalRef.current?.dismiss(),
  }));

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.4}
        style={[props.style, { backgroundColor: currentTheme.colors.overlay }]}
      />
    ),
    [currentTheme.colors.overlay],
  );

  const handleSelect = (nextSector: JobSector) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedSector(nextSector);
  };

  const handleConfirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (selectedSector !== sector) {
      pendingSector.current = selectedSector;
    }
    bottomSheetModalRef.current?.dismiss();
  };

  const handleDismiss = useCallback(() => {
    const nextSector = pendingSector.current;
    pendingSector.current = null;
    if (nextSector) {
      void setSector(nextSector);
    }
    onClose?.();
  }, [onClose, setSector]);

  return (
    <BottomSheetModal
      ref={bottomSheetModalRef}
      snapPoints={snapPoints}
      onDismiss={handleDismiss}
      onChange={handleSheetChange}
      backdropComponent={renderBackdrop}
      backgroundStyle={{
        backgroundColor: currentTheme.colors.surface,
        borderTopLeftRadius: RADIUS.xl * 1.5,
        borderTopRightRadius: RADIUS.xl * 1.5,
      }}
      handleIndicatorStyle={{
        backgroundColor: alpha(currentTheme.colors.text, 0.15),
        width: 36,
        height: 5,
        borderRadius: 2.5,
      }}
    >
      <BottomSheetView style={styles.container}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: currentTheme.colors.text }]}>Choose your feed</Text>
          <Text style={[styles.subtitle, { color: currentTheme.colors.textMuted }]}>
            Switch between private jobs and government exams
          </Text>
        </View>

        <View style={styles.options}>
          {SECTOR_OPTIONS.map((option) => {
            const isSelected = selectedSector === option.id;
            const Icon = option.Icon;
            return (
              <Pressable
                key={option.id}
                onPress={() => handleSelect(option.id)}
                accessibilityRole="radio"
                accessibilityLabel={option.label + '. ' + option.description}
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  {
                    backgroundColor: isSelected
                      ? alpha(currentTheme.colors.primary, 0.08)
                      : alpha(currentTheme.colors.text, 0.03),
                    borderColor: isSelected
                      ? currentTheme.colors.primary
                      : currentTheme.colors.borderHairline,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.optionIcon,
                    { backgroundColor: alpha(currentTheme.colors.primary, 0.1) },
                  ]}
                >
                  <Icon size={20} color={currentTheme.colors.primary} />
                </View>
                <View style={styles.optionText}>
                  <Text style={[styles.optionLabel, { color: currentTheme.colors.text }]}>
                    {option.label}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={[styles.optionDescription, { color: currentTheme.colors.textMuted }]}
                  >
                    {option.description}
                  </Text>
                </View>
                <View
                  style={[
                    styles.radioOuter,
                    {
                      borderColor: isSelected
                        ? currentTheme.colors.primary
                        : currentTheme.colors.borderHairline,
                    },
                  ]}
                >
                  {isSelected ? (
                    <View
                      style={[
                        styles.radioInner,
                        { backgroundColor: currentTheme.colors.primary },
                      ]}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={handleConfirm}
          accessibilityRole="button"
          accessibilityLabel="Confirm sector"
          style={({ pressed }) => [
            styles.confirmButton,
            { backgroundColor: currentTheme.colors.primary },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.confirmLabel, { color: currentTheme.colors.background }]}>
            Confirm
          </Text>
        </Pressable>
      </BottomSheetView>
    </BottomSheetModal>
  );
});

SectorSheet.displayName = 'SectorSheet';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  header: {
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  title: {
    fontSize: mScale(18),
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: mScale(13),
    fontWeight: '500',
    marginTop: 2,
  },
  options: {
    gap: SPACING.md,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.7,
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    flex: 1,
    minWidth: 0,
  },
  optionLabel: {
    fontSize: mScale(15),
    fontWeight: '700',
  },
  optionDescription: {
    fontSize: mScale(12),
    fontWeight: '500',
    lineHeight: mScale(16),
    marginTop: 2,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  confirmButton: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.lg,
  },
  confirmLabel: {
    fontSize: mScale(14),
    fontWeight: '800',
  },
});
