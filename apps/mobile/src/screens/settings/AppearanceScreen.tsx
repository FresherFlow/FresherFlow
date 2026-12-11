import React, { useCallback, memo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Check from 'lucide-react-native/dist/esm/icons/check';
import Palette from 'lucide-react-native/dist/esm/icons/palette';
import Moon from 'lucide-react-native/dist/esm/icons/moon';
import Sun from 'lucide-react-native/dist/esm/icons/sun';
import Smartphone from 'lucide-react-native/dist/esm/icons/smartphone';
import Zap from 'lucide-react-native/dist/esm/icons/zap';
import PanelBottom from 'lucide-react-native/dist/esm/icons/panel-bottom';
import AppWindow from 'lucide-react-native/dist/esm/icons/app-window';
import * as Haptics from 'expo-haptics';

import { useTheme } from '@/contexts/ThemeContext';
import { MenuRow, SettingsToggleRow } from '@/screens/profile/SettingsScreen';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@/navigation/types';
import { useAppPreferencesStore } from '@/store/useAppPreferencesStore';


// Premium System
import { mScale } from '@/system/constants/dimensions';
import { TYPOGRAPHY } from '@/system/constants/typography';
import { Screen } from '@/system/layout/Layout';
import { SecondaryHeader, SurfaceCard } from '@/system/components/PremiumPrimitives';

type Props = NativeStackScreenProps<RootStackParamList, 'Appearance'>;

const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

const AppearanceScreen = ({ navigation }: Props) => {
  const insets = useSafeAreaInsets();
  const { currentTheme, themeMode, setThemeMode, isAmoled, toggleAmoled } = useTheme();
  const { bottomNavStyle, setBottomNavStyle } = useAppPreferencesStore();

  const handleModeSelect = useCallback((mode: 'light' | 'dark' | 'system') => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setThemeMode(mode);
  }, [setThemeMode]);

  const onToggleAmoled = useCallback((value: boolean) => {
    toggleAmoled(value);
  }, [toggleAmoled]);

  const handleNavStyleSelect = useCallback((style: 'classic' | 'floating') => {
    void Haptics.selectionAsync();
    setBottomNavStyle(style);
  }, [setBottomNavStyle]);

  const isDarkMode = currentTheme.mode === 'dark';

  return (
    <Screen safe={false} style={{ backgroundColor: currentTheme.colors.background }}>
      <StatusBar barStyle={currentTheme.mode === 'dark' ? 'light-content' : 'dark-content'} />
      
      <View style={[styles.stickyHeader, { paddingTop: insets.top + 10 }]}>
        <SecondaryHeader 
            title="Appearance" 
            onBack={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('Main' as never);
              }
            }}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: currentTheme.colors.textMuted }]}>Display Mode</Text>
          <SurfaceCard style={styles.groupCard}>
            <MenuRow
              icon={Moon}
              label={isAmoled && themeMode === 'dark' ? "Amoled" : "Dark"}
              subtitle="Dark interface"
              onPress={() => handleModeSelect('dark')}
              currentTheme={currentTheme}
              trailing={themeMode === 'dark' ? <Check size={20} color={currentTheme.colors.primary} /> : <View style={styles.trailingSpacer} />}
            />
            <MenuRow
              icon={Sun}
              label="Light"
              subtitle="Light interface"
              onPress={() => handleModeSelect('light')}
              currentTheme={currentTheme}
              trailing={themeMode === 'light' ? <Check size={20} color={currentTheme.colors.primary} /> : <View style={styles.trailingSpacer} />}
            />
            <MenuRow
              icon={Smartphone}
              label="System"
              subtitle="Match device settings"
              onPress={() => handleModeSelect('system')}
              currentTheme={currentTheme}
              isLast
              trailing={themeMode === 'system' ? <Check size={20} color={currentTheme.colors.primary} /> : <View style={styles.trailingSpacer} />}
            />
          </SurfaceCard>
        </View>

        {isDarkMode && (
            <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: currentTheme.colors.textMuted }]}>Oled Optimization</Text>
                <SurfaceCard style={styles.groupCard}>
                  <SettingsToggleRow
                      icon={Zap}
                      label="Amoled Black"
                      subtitle="Pure black background for OLED screens"
                      value={isAmoled}
                      onValueChange={onToggleAmoled}
                      currentTheme={currentTheme}
                      isLast
                  />
                </SurfaceCard>
            </View>
        )}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: currentTheme.colors.textMuted }]}>Navigation Style</Text>
          <SurfaceCard style={styles.groupCard}>
            <MenuRow
              icon={PanelBottom}
              label="Classic"
              subtitle="Docked bottom bar"
              onPress={() => handleNavStyleSelect('classic')}
              currentTheme={currentTheme}
              trailing={bottomNavStyle === 'classic' ? <Check size={20} color={currentTheme.colors.primary} /> : <View style={styles.trailingSpacer} />}
            />
            <MenuRow
              icon={AppWindow}
              label="Floating"
              subtitle="Floating glass pill"
              onPress={() => handleNavStyleSelect('floating')}
              currentTheme={currentTheme}
              isLast
              trailing={bottomNavStyle === 'floating' ? <Check size={20} color={currentTheme.colors.primary} /> : <View style={styles.trailingSpacer} />}
            />
          </SurfaceCard>
        </View>

        <View style={[styles.infoBox, { backgroundColor: alpha(currentTheme.colors.text, 0.03), borderColor: alpha(currentTheme.colors.border, 0.3) }]}>
          <View style={[styles.infoIcon, { backgroundColor: alpha(currentTheme.colors.primary, 0.1) }]}>
            <Palette size={20} color={currentTheme.colors.primary} />
          </View>
          <View style={styles.infoTextContainer}>
            <Text style={[styles.infoTitle, { color: currentTheme.colors.text }]}>Adaptive Interface</Text>
            <Text style={[styles.infoSubtitle, { color: currentTheme.colors.textMuted }]}>
              {themeMode === 'system' 
                ? "System mode automatically matches your device's global display settings."
                : `Currently using a custom ${themeMode} interface override.`}
            </Text>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
};

const styles = StyleSheet.create({
  stickyHeader: {
    zIndex: 10,
  },
  content: {
    paddingBottom: 40,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  section: {
    marginTop: 16,
    marginBottom: 24,
  },
  sectionTitle: {
      ...TYPOGRAPHY.label,
      marginBottom: 12,
      marginLeft: 4,
  },
  groupCard: {
    padding: 0,
    borderRadius: 16,
    paddingVertical: 0,
    overflow: 'hidden',
  },
  trailingSpacer: {
    width: 20,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  infoIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTextContainer: {
    flex: 1,
  },
  infoTitle: {
      fontSize: mScale(16),
      fontWeight: '800',
      letterSpacing: -0.5,
  },
  infoSubtitle: {
      fontSize: mScale(13),
      fontWeight: '500',
      marginTop: 2,
      lineHeight: 18,
  },
});

export default memo(AppearanceScreen);
