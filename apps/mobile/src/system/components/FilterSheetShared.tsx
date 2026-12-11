import React from 'react';
import {
    StyleSheet,
    View,
    Text,
    TouchableOpacity,
    Platform,
    BackHandler,
    StyleProp,
    ViewStyle,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import X from 'lucide-react-native/dist/esm/icons/x';
import {
    BottomSheetModal,
    BottomSheetView,
    BottomSheetScrollView,
    BottomSheetBackdrop,
    BottomSheetBackdropProps,
    BottomSheetFooter,
    BottomSheetFooterProps,
} from '@gorhom/bottom-sheet';
import { useTheme } from '@/contexts/ThemeContext';
import { alpha } from '@/theme';
import { mScale, SPACING, RADIUS } from '../constants/dimensions';

/**
 * Shared shell for the explore filter sheets (FilterSheet / GovtFilterSheet).
 *
 * Both sheets had byte-identical sheet chrome: the BottomSheetModal wiring
 * (snap point, backdrop, footer, handle), the header with close button, the
 * hardware-back handling, the Clear All / Apply Filters footer, the
 * FilterSection layout and the Option chip row. Only the filter state,
 * toggle handlers, section content and reset payload are sheet-specific and
 * stay in the owning components.
 *
 * Two visual values differed between the sheets and are passed in to keep
 * the rendered output unchanged: the header title size (22 vs 20) and the
 * option label size (14 vs 13, see FilterOption's `labelFontSize`).
 */
export interface FilterSheetRef {
    present: () => void;
    dismiss: () => void;
}

export interface FilterOptionProps {
    label: string;
    active: boolean;
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
    labelFontSize?: number;
}

export const FilterOption = ({
    label,
    active,
    onPress,
    style,
    labelFontSize = mScale(14),
}: FilterOptionProps) => {
    const { currentTheme } = useTheme();
    return (
        <TouchableOpacity
            activeOpacity={0.7}
            onPress={onPress}
            style={[
                styles.option,
                {
                    backgroundColor: active ? alpha(currentTheme.colors.primary, 0.1) : currentTheme.colors.surfaceMuted,
                    borderColor: active ? currentTheme.colors.primary : alpha(currentTheme.colors.border, 0.1),
                },
                style,
            ]}
        >
            <Text style={[styles.optionText, { color: active ? currentTheme.colors.primary : currentTheme.colors.text, fontSize: labelFontSize }]}>
                {label}
            </Text>
        </TouchableOpacity>
    );
};

export const FilterSection = ({
    title,
    children,
    scrollable = false,
}: {
    title: string;
    children: React.ReactNode;
    scrollable?: boolean;
}) => {
    const { currentTheme } = useTheme();
    return (
        <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: currentTheme.colors.textMuted }]}>{title}</Text>
            {scrollable ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: SPACING.lg }}>
                    {children}
                </ScrollView>
            ) : (
                <View style={styles.optionsGrid}>
                    {children}
                </View>
            )}
        </View>
    );
};

interface FilterSheetShellProps {
    title: string;
    titleFontSize: number;
    sheetRef: React.RefObject<BottomSheetModal | null>;
    /** Snap points for the modal; defaults to the legacy 85%. The unified sheet passes 70%. */
    snapPoints?: string[];
    onClose?: () => void;
    onApplyPress: () => void;
    onResetPress: () => void;
    onSheetChange?: (index: number) => void;
    children: React.ReactNode;
}

export const FilterSheetShell = ({
    title,
    titleFontSize,
    sheetRef,
    snapPoints: snapPointsProp,
    onClose,
    onApplyPress,
    onResetPress,
    onSheetChange,
    children,
}: FilterSheetShellProps) => {
    const { currentTheme } = useTheme();
    const [isVisible, setIsVisible] = React.useState(false);
    const snapPoints = React.useMemo(() => snapPointsProp ?? ['85%'], [snapPointsProp]);

    const handleSheetChange = React.useCallback(
        (index: number) => {
            setIsVisible(index >= 0);
            onSheetChange?.(index);
        },
        [onSheetChange]
    );

    React.useEffect(() => {
        const handleBackPress = () => {
            if (isVisible) {
                sheetRef.current?.dismiss();
                return true;
            }
            return false;
        };

        const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
        return () => subscription.remove();
    }, [isVisible, sheetRef]);

    const renderBackdrop = React.useCallback(
        (props: BottomSheetBackdropProps) => (
            <BottomSheetBackdrop
                {...props}
                appearsOnIndex={0}
                disappearsOnIndex={-1}
                opacity={0.4}
                style={[props.style, { backgroundColor: currentTheme.colors.overlay }]}
            />
        ),
        [currentTheme.colors.overlay]
    );

    const renderFooter = React.useCallback(
        (props: BottomSheetFooterProps) => (
            <BottomSheetFooter {...props} bottomInset={0}>
                <View style={[styles.footer, {
                    borderTopColor: alpha(currentTheme.colors.border, 0.1),
                    backgroundColor: currentTheme.colors.surface,
                }]}>
                    <TouchableOpacity
                        onPress={onResetPress}
                        style={[styles.resetBtn, { borderColor: currentTheme.colors.border }]}
                    >
                        <Text style={[styles.resetText, { color: currentTheme.colors.textMuted }]}>Clear All</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={onApplyPress}
                        style={[styles.applyBtn, { backgroundColor: currentTheme.colors.text }]}
                    >
                        <Text style={[styles.applyText, { color: currentTheme.colors.background }]}>Apply Filters</Text>
                    </TouchableOpacity>
                </View>
            </BottomSheetFooter>
        ),
        [currentTheme, onResetPress, onApplyPress]
    );

    return (
        <BottomSheetModal
            ref={sheetRef}
            snapPoints={snapPoints}
            onDismiss={onClose}
            onChange={handleSheetChange}
            backdropComponent={renderBackdrop}
            footerComponent={renderFooter}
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
            <BottomSheetView style={{ flex: 1 }}>
                <View style={styles.header}>
                    <Text style={[styles.title, { color: currentTheme.colors.text, fontSize: titleFontSize }]}>{title}</Text>
                    <TouchableOpacity onPress={() => sheetRef.current?.dismiss()} style={[styles.closeBtn, { backgroundColor: alpha(currentTheme.colors.text, 0.05) }]}>
                        <X size={20} color={currentTheme.colors.text} />
                    </TouchableOpacity>
                </View>

                <BottomSheetScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={[styles.scrollContent, { paddingBottom: 100 }]}
                >
                    {children}
                </BottomSheetScrollView>
            </BottomSheetView>
        </BottomSheetModal>
    );
};

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: SPACING.lg,
        marginBottom: SPACING.lg,
    },
    title: {
        fontWeight: '900',
        letterSpacing: -0.5,
    },
    closeBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    scrollContent: {
        paddingHorizontal: SPACING.lg,
        paddingBottom: 40,
    },
    section: {
        marginBottom: SPACING.xl,
    },
    sectionTitle: {
        fontSize: mScale(12),
        fontWeight: '900',
        letterSpacing: 0.5,
        marginBottom: SPACING.md,
    },
    optionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    option: {
        flex: 1,
        minWidth: '30%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 12,
        borderRadius: RADIUS.md,
        borderWidth: 1,
    },
    optionText: {
        fontWeight: '700',
    },
    footer: {
        padding: SPACING.lg,
        paddingBottom: Platform.OS === 'ios' ? 40 : SPACING.lg,
        flexDirection: 'row',
        gap: 12,
        borderTopWidth: 1,
    },
    resetBtn: {
        flex: 1,
        height: 56,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    resetText: {
        fontSize: 16,
        fontWeight: '700',
    },
    applyBtn: {
        flex: 2,
        height: 56,
        borderRadius: RADIUS.lg,
        alignItems: 'center',
        justifyContent: 'center',
    },
    applyText: {
        fontSize: 16,
        fontWeight: '700',
    },
});
