import React from 'react';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScreenErrorBoundary } from '@/system/components/ScreenErrorBoundary';
import { FloatingNav } from '@/system/components/chrome/FloatingNav';

import FeedScreen from '@/screens/feed/FeedScreen';
import ExploreScreen from '@/screens/feed/ExploreScreen';
import GovtFeedScreen from '@/screens/feed/GovtFeedScreen';
import GovtExploreScreen from '@/screens/feed/GovtExploreScreen';
import ShareScreen from '@/screens/social/ShareScreen';
import SavedScreen from '@/screens/feed/SavedScreen';
import SettingsScreen from '@/screens/profile/SettingsScreen';
import AppearanceScreen from '@/screens/settings/AppearanceScreen';
import AppPreferencesScreen from '@/screens/settings/AppPreferencesScreen';
import BottomNavPreferencesScreen from '@/screens/settings/BottomNavPreferencesScreen';
import FeedTabsPreferencesScreen from '@/screens/settings/FeedTabsPreferencesScreen';
import AccountManageScreen from '@/screens/settings/AccountManageScreen';

import { useSectorStore } from '@/store/useSectorStore';
import { useAppPreferencesStore } from '@/store/useAppPreferencesStore';

import { RootStackParamList } from './types';

const Tab = createBottomTabNavigator<RootStackParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const FeedRouter = (props: NativeStackScreenProps<RootStackParamList, 'FeedList'>) => {
  const { sector } = useSectorStore();
  return sector === 'GOVERNMENT' ? <GovtFeedScreen {...props} /> : <FeedScreen {...props} />;
};

const ExploreRouter = (props: NativeStackScreenProps<RootStackParamList, 'ExploreMain'>) => {
  const { sector } = useSectorStore();
  return sector === 'GOVERNMENT' ? <GovtExploreScreen {...props} /> : <ExploreScreen {...props} />;
};

const FeedStack = () => (
  <ScreenErrorBoundary>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="FeedList" component={FeedRouter} />
    </Stack.Navigator>
  </ScreenErrorBoundary>
);

const ExploreStack = () => (
  <ScreenErrorBoundary>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="ExploreMain" component={ExploreRouter} />
    </Stack.Navigator>
  </ScreenErrorBoundary>
);

const SavedStack = () => (
  <ScreenErrorBoundary>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="SavedList" component={SavedScreen} />
    </Stack.Navigator>
  </ScreenErrorBoundary>
);

const ProfileStackNav = createNativeStackNavigator<RootStackParamList>();

const ProfileStack = () => (
  <ScreenErrorBoundary>
    <ProfileStackNav.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
      <ProfileStackNav.Screen name="ProfileMain" component={SettingsScreen} />
      <ProfileStackNav.Screen name="Appearance" component={AppearanceScreen} />
      <ProfileStackNav.Screen name="AppPreferences" component={AppPreferencesScreen} />
      <ProfileStackNav.Screen name="BottomNavPreferences" component={BottomNavPreferencesScreen} />
      <ProfileStackNav.Screen name="FeedTabsPreferences" component={FeedTabsPreferencesScreen} />
      <ProfileStackNav.Screen name="AccountManage" component={AccountManageScreen} />
      {/* ShareMain is no longer a tab. The Stack.Screen registration is kept
          here (Profile stack); linking.ts maps /share to
          Main > Profile > ShareMain. */}
      <ProfileStackNav.Screen name="ShareMain" component={ShareScreen} />
    </ProfileStackNav.Navigator>
  </ScreenErrorBoundary>
);

const renderTabBar = (props: BottomTabBarProps) => <FloatingNav {...props} />;

export const MainTabNavigator = () => {
  const hiddenTabs = useAppPreferencesStore(s => s.hiddenTabs);

  return (
    <Tab.Navigator
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
        freezeOnBlur: true,
        lazy: false,
      }}
    >
      <Tab.Screen
        name="Feed"
        component={FeedStack}
        options={{
          tabBarLabel: 'Feed',
          tabBarButton: hiddenTabs.includes('Feed') ? () => null : undefined,
        }}
      />
      <Tab.Screen
        name="Explore"
        component={ExploreStack}
        options={{
          tabBarLabel: 'Explore',
          tabBarButton: hiddenTabs.includes('Explore') ? () => null : undefined,
        }}
      />
      <Tab.Screen
        name="Saved"
        component={SavedStack}
        options={{
          tabBarLabel: 'Saved',
          tabBarButton: hiddenTabs.includes('Saved') ? () => null : undefined,
        }}
      />
      <Tab.Screen name="Profile" component={ProfileStack} options={{ tabBarLabel: 'Profile' }} />
    </Tab.Navigator>
  );
};
