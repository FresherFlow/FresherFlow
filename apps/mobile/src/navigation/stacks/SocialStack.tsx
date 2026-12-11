import React from 'react';
import type { RootNativeStackNavigator } from '../types';
import InviteScreen from '@/screens/social/InviteScreen';
import NotificationsScreen from '@/screens/social/NotificationsScreen';
import MySharesScreen from '@/screens/social/MySharesScreen';

export const SocialStack = (Stack: RootNativeStackNavigator) => (
  <Stack.Group>
    <Stack.Screen name="Invite" component={InviteScreen} />
    <Stack.Screen name="Notifications" component={NotificationsScreen} />
    <Stack.Screen name="MyShares" component={MySharesScreen} />
  </Stack.Group>
);
