globalThis.RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS = true;
import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { getMessaging, setBackgroundMessageHandler, onMessage } from '@react-native-firebase/messaging';
import App from './App';

// Register background handler early to process FCM messages in the background/quit state
setBackgroundMessageHandler(getMessaging(), async remoteMessage => {
  console.log('[FCM] Message handled in the background!', remoteMessage);
});

// Show a local notification when an FCM data/notification message arrives while the app is foregrounded
onMessage(getMessaging(), async remoteMessage => {
  const { Notifications } = require('expo-notifications');
  await Notifications.scheduleNotificationAsync({
    content: {
      title: remoteMessage.notification?.title ?? remoteMessage.data?.title ?? 'FresherFlow',
      body:  remoteMessage.notification?.body  ?? remoteMessage.data?.body  ?? '',
      data:  remoteMessage.data ?? {},
      sound: 'default',
    },
    trigger: null, // deliver immediately
  });
});

registerRootComponent(App);
