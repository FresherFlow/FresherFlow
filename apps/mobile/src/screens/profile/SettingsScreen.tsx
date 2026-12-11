import React, { memo, useRef, useCallback, useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Image,
  Share,
  Animated,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import UserIcon from 'lucide-react-native/dist/esm/icons/user';
import ChevronRight from 'lucide-react-native/dist/esm/icons/chevron-right';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Award from 'lucide-react-native/dist/esm/icons/award';
import Palette from 'lucide-react-native/dist/esm/icons/palette';
import Settings from 'lucide-react-native/dist/esm/icons/settings';
import Bell from 'lucide-react-native/dist/esm/icons/bell';
import Users from 'lucide-react-native/dist/esm/icons/users';
import History from 'lucide-react-native/dist/esm/icons/rotate-ccw-clock';
import Info from 'lucide-react-native/dist/esm/icons/info';
import RefreshCw from 'lucide-react-native/dist/esm/icons/refresh-cw';
import Share2 from 'lucide-react-native/dist/esm/icons/share-2';
import Building2 from 'lucide-react-native/dist/esm/icons/building-2';
import BookOpen from 'lucide-react-native/dist/esm/icons/book-open';
import Landmark from 'lucide-react-native/dist/esm/icons/landmark';
import * as Haptics from 'expo-haptics';

import { useTheme, AppTheme } from '@/contexts/ThemeContext';
import { alpha } from '@/theme';
import { useProfile } from '@/hooks/useProfile';
import { useAuthStore } from '@/store/useAuthStore';
import { useFeedStore } from '@/store/useFeedStore';
import { useFollows } from '@/hooks/useFollows';
import { useNotifications } from '@/hooks/useNotifications';
import { useSectorStore } from '@/store/useSectorStore';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@/navigation/types';
import { subscribeToGlobalStats } from '@/utils/firebaseViewsDb';
import { useIsFocused } from '@react-navigation/native';

// Premium System
import { Screen } from '@/system/layout/Layout';
import { SurfaceCard, PremiumHeader } from '@/system/components/PremiumPrimitives';
import { RADIUS, mScale, SPACING } from '@/system/constants/dimensions';
import { TYPOGRAPHY } from '@/system/constants/typography';
import { useUI } from '@/contexts/UIContext';
import { getDisplayHandle } from '@fresherflow/utils';
import { ShareAppBottomSheet } from '@/system/components/ShareAppBottomSheet';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { formatRelativeAge } from '@/utils/formatters';
import { formatCompanyKey } from './settingsScreenUtils';

type Props = NativeStackScreenProps<RootStackParamList, 'ProfileMain'>;

const ProgressCircle = ({ size, progress, color, trackColor }: { size: number, progress: number, color: string, trackColor: string }) => {
  const strokeWidth = 2.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  return (
    <Svg width={size} height={size}>
      <Circle
        stroke={trackColor}
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
        fill="none"
      />
      <Circle
        stroke={color}
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={strokeDashoffset}
        strokeLinecap="round"
        fill="none"
        rotation="-90"
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
};

const SettingsScreen: React.FC<Props> = memo(({ navigation }: Props) => {
  const insets = useSafeAreaInsets();
  const { currentTheme } = useTheme();

  const { user, completionPercentage, fetchProfile, fetchStats } = useProfile();
  const firebaseUser = useAuthStore(s => s.firebaseUser);
  const { sector, setSector } = useSectorStore();
  const isFocused = useIsFocused();
  
  const cachedItems = useFeedStore(s => s.cachedItems);
  const lastSyncedAt = useFeedStore(s => s.lastSyncedAt);
  const feedBuiltAt = useFeedStore(s => s.feedBuiltAt);
  const uniqueCompanies = React.useMemo(() => {
     if (!cachedItems || cachedItems.length === 0) return 0;
     const set = new Set<string>();
     cachedItems.forEach(item => {
        if (item.company) set.add(item.company);
     });
     return set.size;
  }, [cachedItems]);

  const jobsStr = cachedItems?.length > 0 ? cachedItems.length.toString() : '- -';
  const compStr = uniqueCompanies > 0 ? uniqueCompanies.toString() : '- -';

  // Two different facts, deliberately shown apart:
  //  - when the CDN snapshot behind the cache was built
  //  - when this device last synced it
  const feedBuiltLabel = formatRelativeAge(feedBuiltAt);
  const lastSyncedLabel = formatRelativeAge(lastSyncedAt);
  const feedSyncLabel = feedBuiltLabel
      ? `Feed built ${feedBuiltLabel} · Last synced ${lastSyncedLabel ?? 'never'}`
      : (lastSyncedLabel ? `Last synced ${lastSyncedLabel}` : null);

  useEffect(() => {
    if (isFocused && user && !user.isAnonymous) {
      void fetchProfile();
      void fetchStats();
    }
  }, [isFocused, user, fetchProfile, fetchStats]);

  const [globalStats, setGlobalStats] = useState({ downloads: 0, activeUsers: 0 });

  useEffect(() => {
    const unsubscribe = subscribeToGlobalStats((stats) => {
      setGlobalStats(stats);
    });
    return unsubscribe;
  }, []);
  const { unreadCount } = useNotifications();
  const { follows, unfollow } = useFollows();
  const { hideTabBar, showTabBar } = useUI();
  const isAnonymous = !user || user.isAnonymous;

  const onNavigate = (screen: keyof RootStackParamList) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate(isAnonymous ? ('Auth' as never) : (screen as never));
  };

  const shareSheetRef = useRef<BottomSheetModal>(null);

  const handleShareApp = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    shareSheetRef.current?.present();
  }, []);

  return (
    <Screen safe={false} style={{ backgroundColor: currentTheme.colors.background }}>
      <StatusBar barStyle={currentTheme.mode === 'dark' ? 'light-content' : 'dark-content'} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
            styles.scrollContent,
            {
                paddingTop: 30, // Keeps the header down initially (Nuvio type)
                paddingBottom: insets.bottom + 120,
            }
        ]}
        stickyHeaderIndices={[0]}
      >
          {/* Sticky Header Page Title & Action Slot */}
          <View style={{
              backgroundColor: currentTheme.colors.background,
              paddingTop: insets.top,
              paddingBottom: 4,
          }}>
              <PremiumHeader
                  title="Settings"
                  rightSlot={
                      <TouchableOpacity
                        activeOpacity={0.7}
                        style={styles.notificationBtn}
                        onPress={() => navigation.navigate('Notifications')}
                      >
                          <Bell size={24} color={currentTheme.colors.text} />
                          {unreadCount > 0 && (
                              <View style={[styles.badge, { backgroundColor: currentTheme.colors.primary, borderColor: currentTheme.colors.background }]} />
                          )}
                      </TouchableOpacity>
                  }
              />
          </View>

          <View style={styles.container}>
              


              {/* Menu Sections */}
              <View style={styles.menuSections}>
                  
                  <>
                        <View style={styles.identityHeaderCompact}>
                            <View style={[styles.avatarBox, { backgroundColor: alpha(currentTheme.colors.text, 0.03), borderColor: alpha(currentTheme.colors.border, 0.1) }]}>
                                {isAnonymous ? (
                                    <UserIcon size={20} color={currentTheme.colors.text} strokeWidth={2} />
                                ) : firebaseUser?.photoURL ? (
                                    <Image source={{ uri: firebaseUser.photoURL }} style={styles.avatarImage} />
                                ) : (
                                    <Text style={[styles.avatarInitials, { color: currentTheme.colors.primary }]}>
                                        {getDisplayHandle(user).replace('@', '').substring(0, 2).toUpperCase()}
                                    </Text>
                                )}
                            </View>
                            <View style={styles.identityInfo}>
                                <Text style={[styles.name, { color: currentTheme.colors.text }]}>
                                    {isAnonymous ? 'Guest Explorer' : (user?.fullName || getDisplayHandle(user))}
                                </Text>
                                <Text style={[styles.email, { color: currentTheme.colors.textMuted }]} numberOfLines={1}>
                                    {isAnonymous ? 'Sign in to sync your progress' : (user?.username ? `@${user.username}` : user?.email)}
                                </Text>
                            </View>

                            {isAnonymous ? (
                                <TouchableOpacity 
                                    style={[styles.signInBtnSmall, { backgroundColor: currentTheme.colors.primary }]}
                                    onPress={() => navigation.navigate('Auth')}
                                >
                                    <Text style={[styles.signInBtnSmallText, { color: currentTheme.colors.inverseText }]}>Sign In</Text>
                                </TouchableOpacity>
                            ) : (!user?.username ? (
                                <TouchableOpacity 
                                    style={[styles.signInBtnSmall, { backgroundColor: currentTheme.colors.primary }]}
                                    onPress={() => navigation.navigate('ProfileChooseUsername')}
                                >
                                    <Text style={[styles.signInBtnSmallText, { color: currentTheme.colors.inverseText }]}>Set Handle</Text>
                                </TouchableOpacity>
                            ) : (
                                <TouchableOpacity 
                                    style={completionPercentage === 0 ? [styles.signInBtnSmall, { backgroundColor: currentTheme.colors.primary }] : [styles.completionBadge, { backgroundColor: alpha(currentTheme.colors.primary, 0.1) }]}
                                    onPress={() => navigation.navigate('CareerProfile')}
                                >
                                    {completionPercentage === 0 ? (
                                        <Text style={[styles.signInBtnSmallText, { color: currentTheme.colors.inverseText }]}>
                                            Update Profile
                                        </Text>
                                    ) : (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <ProgressCircle 
                                                size={14} 
                                                progress={completionPercentage} 
                                                color={currentTheme.colors.primary} 
                                                trackColor={alpha(currentTheme.colors.primary, 0.2)} 
                                            />
                                            <Text style={[styles.completionText, { color: currentTheme.colors.primary }]}>
                                                {completionPercentage}%
                                            </Text>
                                        </View>
                                    )}
                                </TouchableOpacity>
                            ))}
                        </View>
                  </>

                  <>
                        <Text style={[styles.groupLabel, { color: currentTheme.colors.textMuted }]}>Account</Text>
                        <SurfaceCard style={styles.groupCard}>
                            <MenuRow
                                icon={sector === 'PRIVATE' ? Landmark : Briefcase}
                                label="Switch mode (Beta)"
                                subtitle={sector === 'PRIVATE' ? "Change to government jobs" : "Change to private jobs"}
                                onPress={() => {
                                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                    navigation.navigate('SectorSelection');
                                }}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={Settings}
                                label="Account & Privacy"
                                subtitle="Manage credentials & sessions"
                                onPress={() => onNavigate('AccountManage')}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={Award}
                                label="Career Profile"
                                subtitle={isAnonymous ? "Sign in to edit profile" : "Update your details"}
                                onPress={() => onNavigate('CareerProfile')}
                                currentTheme={currentTheme}
                                isLast
                            />
                        </SurfaceCard>
                  </>

                  <>
                        <Text style={[styles.groupLabel, { color: currentTheme.colors.textMuted }]}>General</Text>
                        <SurfaceCard style={styles.groupCard}>
                            <MenuRow
                                icon={Palette}
                                label="Appearance"
                                subtitle="Customize theme & dark mode"
                                onPress={() => navigation.navigate('Appearance')}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={Settings} // Replace with a generic slider/settings icon later if needed
                                label="App Preferences"
                                subtitle="Browser, feed & layout settings"
                                onPress={() => onNavigate('AppPreferences')} // Wiring to new future screen
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={Briefcase}
                                label="Application Tracker"
                                subtitle="Track your active job applications"
                                onPress={() => onNavigate('ApplicationTracker')}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={Building2}
                                label="Companies"
                                subtitle="Manage companies you follow"
                                onPress={() => onNavigate('FollowedCompanies')}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={History}
                                label="My Shares"
                                subtitle="Jobs, referrals & resources"
                                onPress={() => onNavigate('MyShares')}
                                currentTheme={currentTheme}
                            />
                            <MenuRow
                                icon={BookOpen}
                                label="Prep Resources"
                                subtitle="Guides & Topic Lounge"
                                onPress={() => onNavigate('ResourcesDirectory')}
                                currentTheme={currentTheme}
                                isLast
                            />
                        </SurfaceCard>
                  </>



                  <Text style={[styles.groupLabel, { color: currentTheme.colors.textMuted }]}>About</Text>
                  <SurfaceCard style={styles.groupCard}>
                      <MenuRow
                        icon={Info}
                        label="About FresherFlow"
                        subtitle="Version info & support details"
                        onPress={() => navigation.navigate('About')}
                        currentTheme={currentTheme}
                      />
                      <MenuRow
                        icon={RefreshCw}
                        label="Software Updates"
                        subtitle="Check for instant OTA updates"
                        onPress={() => navigation.navigate('OTAUpdates')}
                        currentTheme={currentTheme}
                        isLast
                      />
                  </SurfaceCard>

                  {/* CDN Stats Card */}
                  <SurfaceCard style={{ marginTop: 20, padding: 16, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
                      <View style={{ alignItems: 'center' }}>
                          <Text style={{ fontSize: 22, fontWeight: '800', color: currentTheme.colors.text, letterSpacing: -0.5 }}>
                              {jobsStr}
                          </Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: currentTheme.colors.textMuted, marginTop: 4, letterSpacing: 0.5 }}>
                              Active Jobs
                          </Text>
                      </View>
                      <View style={{ width: 1, height: 32, backgroundColor: alpha(currentTheme.colors.border, 0.5) }} />
                      <View style={{ alignItems: 'center' }}>
                          <Text style={{ fontSize: 22, fontWeight: '800', color: currentTheme.colors.text, letterSpacing: -0.5 }}>
                              {compStr}
                          </Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: currentTheme.colors.textMuted, marginTop: 4, letterSpacing: 0.5 }}>
                              Companies
                          </Text>
                      </View>
                  </SurfaceCard>

                  {feedSyncLabel ? (
                      <Text style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: currentTheme.colors.textMuted,
                          textAlign: 'center',
                          letterSpacing: 0.3,
                          marginTop: 10,
                      }}>
                          {feedSyncLabel}
                      </Text>
                  ) : null}

                  {/* Community Impact Card */}
                  <SurfaceCard style={{ marginTop: 16, marginBottom: 16, padding: 16, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ marginBottom: 2 }}>
                          <Text style={{ fontSize: 24, lineHeight: 30, fontWeight: '800', color: currentTheme.colors.text, letterSpacing: -0.5 }}>
                              {globalStats.downloads > 0 ? globalStats.downloads.toLocaleString() : '- -'}
                          </Text>
                      </View>
                      
                      <Text style={{ fontSize: 13, fontWeight: '600', color: currentTheme.colors.textMuted, textAlign: 'center', letterSpacing: 0.5 }}>
                          People joined FresherFlow
                      </Text>

                      <TouchableOpacity 
                          onPress={handleShareApp}
                          activeOpacity={0.8}
                          style={{
                              marginTop: 14,
                              backgroundColor: currentTheme.colors.primary,
                              paddingVertical: 10,
                              paddingHorizontal: 28,
                              borderRadius: 24,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 8,
                              alignSelf: 'center'
                          }}
                      >
                          <Share2 size={16} color={currentTheme.colors.inverseText} strokeWidth={2.5} />
                          <Text style={{ color: currentTheme.colors.inverseText, fontSize: 14, fontWeight: '800' }}>
                              Share App
                          </Text>
                      </TouchableOpacity>
                  </SurfaceCard>

               </View>
          </View>
      </ScrollView>

      <ShareAppBottomSheet ref={shareSheetRef} />
    </Screen>
  );
});

interface MenuRowProps {
    icon: React.ElementType;
    label: string;
    onPress: () => void;
    isLast?: boolean;
    currentTheme: AppTheme;
    destructive?: boolean;
    subtitle?: string;
    /** Trailing slot (e.g. a check for choice rows). Defaults to a chevron. */
    trailing?: React.ReactNode;
}

/**
 * Shared settings ListRow (54dp): leading icon chip, title + subtitle,
 * trailing chevron/check/value. Used by the Settings hub and choice rows
 * in Appearance; AppPreferences and About consume it via this export.
 */
export const MenuRow = ({ icon: Icon, label, onPress, isLast, currentTheme, destructive, subtitle, trailing }: MenuRowProps) => (
    <TouchableOpacity
        style={[
            styles.menuRow,
            !isLast && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: alpha(currentTheme.colors.border, 0.35),
            },
        ]}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={label}
    >
        <View style={[styles.rowLeftMenu, { flex: 1 }]}>
            <View style={[styles.iconWrapper, { backgroundColor: alpha(destructive ? currentTheme.colors.error : currentTheme.colors.primary, 0.08) }]}>
                <Icon size={18} color={destructive ? currentTheme.colors.error : currentTheme.colors.primary} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
                <Text style={[styles.rowLabel, { color: destructive ? currentTheme.colors.error : currentTheme.colors.text }]} numberOfLines={1}>{label}</Text>
                {subtitle && <Text style={[styles.rowSubtitle, { color: currentTheme.colors.textMuted }]} numberOfLines={1}>{subtitle}</Text>}
            </View>
        </View>
        {trailing ?? <ChevronRight size={18} color={currentTheme.colors.textMuted} />}
    </TouchableOpacity>
);

interface SettingsToggleRowProps {
    icon: React.ElementType;
    label: string;
    subtitle?: string;
    value: boolean;
    onValueChange: (value: boolean) => void;
    currentTheme: AppTheme;
    disabled?: boolean;
    isLast?: boolean;
    onLongPress?: () => void;
}

/**
 * Toggle variant of the settings ListRow (54dp): leading icon chip,
 * title + subtitle, trailing switch. The whole row toggles (single press
 * handler, no nested-switch double-fire); long-press is forwarded for
 * destructive affordances such as deleting a custom feed tab.
 */
export const SettingsToggleRow = ({ icon: Icon, label, subtitle, value, onValueChange, currentTheme, disabled, isLast, onLongPress }: SettingsToggleRowProps) => {
    const animValue = useRef(new Animated.Value(value ? 1 : 0)).current;

    useEffect(() => {
        Animated.spring(animValue, {
            toValue: value ? 1 : 0,
            useNativeDriver: true,
            bounciness: 4,
            speed: 12,
        }).start();
    }, [value, animValue]);

    const translateX = animValue.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 20],
    });

    return (
        <TouchableOpacity
            style={[
                styles.menuRow,
                !isLast && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: alpha(currentTheme.colors.border, 0.35),
                },
                disabled && { opacity: 0.5 },
            ]}
            onPress={() => onValueChange(!value)}
            onLongPress={onLongPress}
            activeOpacity={0.9}
            disabled={disabled}
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: value, disabled: !!disabled }}
        >
            <View style={[styles.rowLeftMenu, { flex: 1 }]}>
                <View style={[styles.iconWrapper, { backgroundColor: alpha(currentTheme.colors.primary, 0.08) }]}>
                    <Icon size={18} color={currentTheme.colors.primary} strokeWidth={2} />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={[styles.rowLabel, { color: currentTheme.colors.text }]} numberOfLines={1}>{label}</Text>
                    {subtitle && <Text style={[styles.rowSubtitle, { color: currentTheme.colors.textMuted }]} numberOfLines={2}>{subtitle}</Text>}
                </View>
            </View>
            <View
                style={[
                    styles.switchTrack,
                    { backgroundColor: value ? currentTheme.colors.primary : alpha(currentTheme.colors.text, 0.16) },
                ]}
            >
                <Animated.View
                    style={[
                        styles.switchThumb,
                        {
                            backgroundColor: value ? currentTheme.colors.background : currentTheme.colors.textMuted,
                            transform: [{ translateX }],
                        },
                    ]}
                />
            </View>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    stickyHeader: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 100,
        paddingHorizontal: 20,
        paddingBottom: 12,
    },
    headerInner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitle: {
        fontSize: mScale(38),
        fontWeight: '900',
        letterSpacing: -1.2,
    },
    headerSubtitle: {
        fontSize: mScale(13),
        fontWeight: '600',
        letterSpacing: 0.5,
        marginTop: 2,
    },
    scrollContent: {
        paddingTop: 0,
    },
    container: {
        paddingHorizontal: 20,
    },
    identityHeaderCompact: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        paddingHorizontal: 8,
        paddingVertical: 6,
        marginBottom: 0,
        marginTop: 0,
    },
    avatarImage: {
        width: '100%',
        height: '100%',
        borderRadius: 24,
    },
    avatarBox: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
    },
    avatarInitials: {
        fontSize: mScale(16),
        fontWeight: '900',
        letterSpacing: 1,
    },
    identityInfo: {
        flex: 1,
    },
    name: {
        fontSize: mScale(15),
        fontWeight: '900',
        letterSpacing: -0.3,
    },
    email: {
        fontSize: 12,
        fontWeight: '700',
        marginTop: 2,
        opacity: 0.8,
    },
    identityDesc: {
        fontSize: 10,
        fontWeight: '800',
        // color removed as it is overridden dynamically
        marginTop: 4,
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    cardDivider: {
        height: 1,
        marginVertical: 16,
        width: '100%',
    },
    cardActions: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    cardActionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 4,
    },
    logoutBtn: {
        // Optional specific styles for logout
    },
    guestCard: {
        padding: 32,
        alignItems: 'center',
        borderRadius: 32,
        marginBottom: 24,
        borderWidth: 1,
    },
    guestIconBox: {
        width: 72,
        height: 72,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    guestTitle: {
        fontSize: 22,
        fontWeight: '900',
        marginBottom: 12,
        textAlign: 'center',
    },
    guestSub: {
        fontSize: 14,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 32,
        paddingHorizontal: 20,
    },
    signInBtnSmall: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    signInBtnSmallText: {
        fontSize: 13,
        fontWeight: '800',
    },
    authButton: {
        height: 60,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 40,
    },
    authButtonText: {
        fontSize: 13,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    cardActionText: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    completionSection: {
        marginBottom: 40,
        padding: 24,
        borderRadius: RADIUS.xl,
    },
    completionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    completionLabel: {
        fontSize: 14,
        fontWeight: '800',
    },
    completionValue: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    progressTrack: {
        height: 6,
        borderRadius: 3,
        width: '100%',
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 3,
    },
    menuSections: {
        gap: 0,
    },
    groupLabel: {
        ...TYPOGRAPHY.label,
        marginLeft: 12,
        marginBottom: 12,
        marginTop: 14,
    },
    groupCard: {
        padding: 0,
        borderRadius: 16,
        paddingVertical: 0,
        overflow: 'hidden',
    },
    simpleStatsCard: {
        marginTop: 24,
        padding: 16,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center',
    },
    simpleStatsText: {
        fontSize: mScale(13),
        fontWeight: '700',
        textAlign: 'center',
    },
    simpleShareRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 16,
        paddingVertical: 12,
    },
    simpleShareText: {
        fontSize: mScale(13),
        fontWeight: '800',
        letterSpacing: -0.2,
    },
    menuRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        minHeight: 54,
        paddingVertical: 8,
        paddingHorizontal: 16,
    },
    switchTrack: {
        width: 48,
        height: 28,
        borderRadius: 14,
        justifyContent: 'center',
        marginLeft: 12,
    },
    switchThumb: {
        width: 22,
        height: 22,
        borderRadius: 11,
        marginLeft: 3,
    },
    rowLeftMenu: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
    },
    iconWrapper: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowLabel: {
        fontSize: mScale(15),
        fontWeight: '600',
    },
    rowSubtitle: {
        fontSize: mScale(13),
        fontWeight: '400',
        marginTop: 1,
    },
    statsRow: {
        flexDirection: 'row',
        padding: 24,
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    statBox: {
        flex: 1,
        alignItems: 'center',
    },
    statValue: {
        fontSize: 20,
        fontWeight: '900',
    },
    statLabel: {
        ...TYPOGRAPHY.label,
        marginTop: 4,
    },
    statDivider: {
        width: 1,
        height: 24,
    },
    notificationBtn: {
        width: mScale(44),
        height: mScale(44),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: -SPACING.sm,
        position: 'relative',
    },
    badge: {
        position: 'absolute',
        top: 10,
        right: 10,
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
        borderColor: 'transparent',
    },
    followsList: {
        padding: 16,
        gap: 8,
    },
    followChip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        flexDirection: 'row',
        alignItems: 'center',
    },
    followChipText: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    completionBadge: {
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        flexDirection: 'row',
        alignItems: 'center',
    },
    completionText: {
        fontSize: 12,
        fontWeight: '800',
    }
});

export default SettingsScreen;
