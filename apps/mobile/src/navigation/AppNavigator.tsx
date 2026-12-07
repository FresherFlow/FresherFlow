import React from 'react';
import { View, ActivityIndicator } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
// AsyncStorage onboarding read removed: app opens straight to Home.

import { useTheme } from '@/contexts/ThemeContext';
import { useAuthStore } from '@/store/useAuthStore';
import { useSectorStore } from '@/store/useSectorStore';
import { useAppPreferencesStore } from '@/store/useAppPreferencesStore';

import { RootStackParamList } from './types';
export type { RootStackParamList };

import { MainTabNavigator } from './MainTabNavigator';
import { AuthStack } from './stacks/AuthStack';
import { DiscoveryStack } from './stacks/DiscoveryStack';
import { ProfileStack } from './stacks/ProfileStack';
import { SocialStack } from './stacks/SocialStack';
import { SettingsStack } from './stacks/SettingsStack';
import { ResourcesStack } from './stacks/ResourcesStack';

const Stack = createNativeStackNavigator<RootStackParamList>();

// --- Full app stack (anonymous + authenticated users) ---
// Auth is a modal inside here — guest users can navigate to it contextually.
const AppStack = ({ initialRouteName = 'Main' }: { initialRouteName?: keyof RootStackParamList }) => (
  <Stack.Navigator
    screenOptions={{ 
      headerShown: false, 
      animation: 'none' 
    }}
    initialRouteName={initialRouteName}
  >
    <Stack.Screen name="Main" component={MainTabNavigator} />
    {AuthStack(Stack)}
    {DiscoveryStack(Stack)}
    {ProfileStack(Stack)}
    {SocialStack(Stack)}
    {SettingsStack(Stack)}
    {ResourcesStack(Stack)}
  </Stack.Navigator>
);

/**
 * AppNavigator replaces the old AuthGate logic.
 * It uses a unified AppStack, allowing contextually pushed screens (like Auth/ChooseUsername)
 * to coexist peacefully with the navigation history.
 */
const AppLoading = () => {
  const { currentTheme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: currentTheme.colors.background, justifyContent: 'center', alignItems: 'center' }}>
      <ActivityIndicator size="large" color={currentTheme.colors.primary} />
    </View>
  );
};

export const AppNavigator = () => {
  const { isSkipLoaded } = useAuthStore();
  const { hasHydrated: sectorHydrated, hydrate: hydrateSector } = useSectorStore();
  const { hasHydrated: prefsHydrated, hydrate: hydratePrefs } = useAppPreferencesStore();
  
  // Open straight to Home (Main tabs). Onboarding, sector selection, and
  // sign-in stay reachable contextually from inside the app instead of
  // blocking the first screen.
  React.useEffect(() => {
    hydrateSector();
    hydratePrefs();
  }, [hydrateSector, hydratePrefs]);

  // Block rendering until auth store, sector, and prefs are resolved
  if (!isSkipLoaded || !sectorHydrated || !prefsHydrated) {
    return <AppLoading />;
  }

  const initialRouteName: keyof RootStackParamList = 'Main';

  return <AppStack initialRouteName={initialRouteName} />;
};
