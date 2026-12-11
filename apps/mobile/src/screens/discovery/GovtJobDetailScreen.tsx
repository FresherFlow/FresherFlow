import React, { memo, useCallback, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  StatusBar,
  Animated,
  InteractionManager,
  LayoutAnimation,
  TextInput,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';
import Reanimated from 'react-native-reanimated';

import IndianRupee from 'lucide-react-native/dist/esm/icons/indian-rupee';
import ExternalLink from 'lucide-react-native/dist/esm/icons/external-link';
import Bookmark from 'lucide-react-native/dist/esm/icons/bookmark';
import Share2 from 'lucide-react-native/dist/esm/icons/share-2';
import Clock from 'lucide-react-native/dist/esm/icons/clock';
import Users from 'lucide-react-native/dist/esm/icons/users';
import Bell from 'lucide-react-native/dist/esm/icons/bell';
import GraduationCap from 'lucide-react-native/dist/esm/icons/graduation-cap';
import Cpu from 'lucide-react-native/dist/esm/icons/cpu';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Flag from 'lucide-react-native/dist/esm/icons/flag';
import LayoutDashboard from 'lucide-react-native/dist/esm/icons/layout-dashboard';
import Eye from 'lucide-react-native/dist/esm/icons/eye';
import MoreVertical from 'lucide-react-native/dist/esm/icons/ellipsis-vertical';
import Copy from 'lucide-react-native/dist/esm/icons/copy';
import Send from 'lucide-react-native/dist/esm/icons/send';
import MessageCircle from 'lucide-react-native/dist/esm/icons/message-circle';
import Check from 'lucide-react-native/dist/esm/icons/check';
import AlertCircle from 'lucide-react-native/dist/esm/icons/circle-alert';
import Search from 'lucide-react-native/dist/esm/icons/search';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CommonActions } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/contexts/ThemeContext';
import { alpha, theme } from '@/theme';
import { useFollows } from '@/hooks/useFollows';
import { RootStackParamList } from '@/navigation/types';
import { useOpportunityDetail } from '@/hooks/useOpportunityDetail';
import { useProfile } from '@/hooks/useProfile';
import { markJobAsSeen } from '@/utils/cache/seenJobs';
import { formatSalary } from '@/utils/formatters';
import { openExternalURL } from '@/utils/browser';
import { calculateOpportunityMatch } from '@fresherflow/utils';

import { useNotifications } from '@fresherflow/frontend-core';
import { useToast } from '@/contexts/ToastContext';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import * as StoreReview from 'expo-store-review';
import { 
    BottomSheetModal, 
    BottomSheetView, 
    BottomSheetBackdrop,
    BottomSheetBackdropProps 
} from '@gorhom/bottom-sheet';
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';
import { WhatsAppIcon, DiscordIcon } from '@/system/components/SocialIcons';


import { TYPOGRAPHY } from '@/system/constants/typography';

// Premium System
import { formatListToTitleCase, toTitleCase } from '@/utils/text';
import { getTypeDisplayLabel, isGovernmentOpportunity } from '@/utils/taxonomy';

import { Screen, Section } from '@/system/layout/Layout';
import { SurfaceCard } from '@/system/components/PremiumPrimitives';
import { TopBar } from '@/system/components/chrome/TopBar';
import { RichText } from '@/utils/richText';
import { PremiumSearchBar } from '@/system/components/PremiumSearchBar';
import { ReportActionSheet, ReportActionSheetRef } from '@/system/components/ReportActionSheet';
import { FeedbackReason, ActionType, Opportunity } from '@fresherflow/types';

import { CompanyLogo } from '@fresherflow/ui/src/CompanyLogo';
import { mScale, SPACING, RADIUS } from '../../system/constants/dimensions';
import { CommentSection } from '@/system/components/CommentSection';
import { TrackerStatusSheet, TrackerStatusSheetRef } from '@/system/components/TrackerStatusSheet';
import { PremiumActionSheet } from '@/system/components/PremiumActionSheet';
import { SuccessModal } from '@/system/components/SuccessModal';

// Modular Government job subcomponents
import { GovtOverviewSection } from './components/GovtOverviewSection';
import { GovtVacanciesSection } from './components/GovtVacanciesSection';
import { GovtPatternSection } from './components/GovtPatternSection';
import { GovtResourcesSection } from './components/GovtResourcesSection';
import { getExpiryInfo } from './detailUtils';
import { buildVacancyTableData, getPhaseAction as getPhaseActionUtil } from './govtJobDetailUtils';


type Props = NativeStackScreenProps<RootStackParamList, 'GovtJobDetail'>;



const GovtJobDetailScreen: React.FC<Props> = memo(({ route, navigation }: Props) => {
  const { currentTheme } = useTheme();
  const accent = theme.colors.ffAccent;
  const accentInk = theme.colors.accentInk;
  const { user } = useAuthStore();
  const isAnonymous = !user || user.isAnonymous;

  const { profile } = useProfile();
  const userProfileSkills = useMemo(() => {
      return (profile?.skills || []).map(s => s.toLowerCase());
  }, [profile?.skills]);

  const { isFollowing, follow, unfollow } = useFollows();
  const insets = useSafeAreaInsets();

  const opportunityId = useMemo(
    () => route.params?.opportunityId ?? route.params?.opportunity?.id ?? route.params?.job?.id ?? null,
    [route.params],
  );

    const {
    opportunity,
    loading,
    isSaved,
    toggleSave,
    isTracking,
    getStatus,
    updateStatus,
    toggleTracking,
    handleShare,
    handleApply,
    handleReport: reportToApi,
    similarOpportunities,
    checkingExpired,
  } = useOpportunityDetail(
    opportunityId,
    route.params?.opportunity ?? route.params?.job ?? null,
    navigation
  );

  const matchResult = useMemo(() => {
    if (!opportunity) return null;
    return calculateOpportunityMatch(profile, opportunity);
  }, [profile, opportunity]);

  const isFollowingCompany = useMemo(() => {
    if (!opportunity?.company) return false;
    const companyKey = opportunity.companyWebsite || opportunity.company;
    return isFollowing('COMPANY', companyKey);
  }, [isFollowing, opportunity?.company, opportunity?.companyWebsite]);

  const { showSuccess } = useToast();
  const { showToast } = useNotifications();

  const handleOpenShare = useCallback(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      if (opportunity) {
          useUIStore.getState().shareSheet.open(opportunity, 'inside');
      }
  }, [opportunity]);

  const handleBack = useCallback(() => {
      if (navigation.canGoBack()) {
          navigation.goBack();
      } else {
          navigation.dispatch(
              CommonActions.reset({
                  index: 0,
                  routes: [{ name: 'Main' }],
              })
          );
      }
  }, [navigation]);

  const reportSheetRef = useRef<ReportActionSheetRef>(null);
  const scrollY = React.useRef(new Animated.Value(0)).current;
  
  const [isSelectionExpanded, setIsSelectionExpanded] = React.useState(false);

  const heroTranslateY = scrollY.interpolate({
    inputRange: [-100, 0, 200],
    outputRange: [50, 0, -50],
    extrapolate: 'clamp',
  });

  const heroScale = scrollY.interpolate({
    inputRange: [-100, 0],
    outputRange: [1.1, 1],
    extrapolate: 'clamp',
  });

  const heroOpacity = scrollY.interpolate({
    inputRange: [0, 200],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  // Entry animations — skip them if data is already available (fast tap from feed)
  const hasInitialData = !!(route.params?.opportunity ?? route.params?.job);
  const fadeAnim1 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim2 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim3 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim4 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim5 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim6 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;
  const fadeAnim7 = React.useRef(new Animated.Value(hasInitialData ? 1 : 0)).current;

  const handleReport = useCallback(() => {
    reportSheetRef.current?.present();
  }, []);



  const lastAnimatedId = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!loading && opportunity && opportunityId && lastAnimatedId.current !== opportunityId) {
      void markJobAsSeen(opportunityId);
      lastAnimatedId.current = opportunityId;
      // Only animate in if we started from 0 (no initial data was passed)
      if (!hasInitialData) {
        Animated.stagger(80, [
          Animated.spring(fadeAnim1, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim2, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim3, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim4, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim5, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim6, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
          Animated.spring(fadeAnim7, { toValue: 1, useNativeDriver: true, tension: 60, friction: 8 }),
        ]).start();
      }
    }
  }, [loading, opportunityId]);



    const trackerSheetRef = useRef<TrackerStatusSheetRef>(null);

    const handleToggleSave = useCallback(() => {
        if (!opportunity) return;
        const wasSaved = isSaved(opportunity.id);
        toggleSave(opportunity);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        showSuccess(wasSaved ? 'Opportunity removed from saves' : 'Opportunity saved successfully!');
    }, [opportunity, isSaved, toggleSave, showSuccess]);

    const handleStatusSelect = useCallback(async (status: ActionType) => {
        if (!opportunity) return;
        trackerSheetRef.current?.dismiss();
        const isCurrentlyTracking = isTracking(opportunity.id);
        
        if (isCurrentlyTracking) {
            await updateStatus(opportunity.id, status);
        } else {
            await toggleTracking(opportunity, status);
        }
        
        showSuccess(`Updated status to ${status.charAt(0) + status.slice(1).toLowerCase()}`);
    }, [opportunity, isTracking, updateStatus, toggleTracking, showSuccess]);

    const [successModalVisible, setSuccessModalVisible] = React.useState(false);
    const [menuVisible, setMenuVisible] = React.useState(false);
    const [isTransitioning, setIsTransitioning] = React.useState(true);
    const [isScrolled, setIsScrolled] = React.useState(false);

    const [postSearchQuery, setPostSearchQuery] = React.useState('');
    const [isVacancyModalVisible, setIsVacancyModalVisible] = React.useState(false);
    const [checkedDocuments, setCheckedDocuments] = React.useState<Record<string, boolean>>({});
    const [expandedSubjects, setExpandedSubjects] = React.useState<Record<string, boolean>>({});
    const [expandedFaqs, setExpandedFaqs] = React.useState<Record<string, boolean>>({});
    const isScrolledRef = React.useRef(false);

    React.useEffect(() => {
        const task = InteractionManager.runAfterInteractions(() => {
            setIsTransitioning(false);
        });
        return () => task.cancel();
    }, []);

    const openTrackerSheet = useCallback(() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        trackerSheetRef.current?.present();
    }, []);

    const expiryInfo = useMemo(
        () => getExpiryInfo(opportunity, currentTheme),
        [opportunity?.expiresAt, currentTheme],
    );

    const govt = opportunity?.governmentJobDetails;
    const recruitingBody = opportunity?.governmentJobDetails?.recruitingBody || opportunity?.company || 'Government Body';

    const vacancyTableData = useMemo(() => buildVacancyTableData(govt), [govt]);

    const getPhaseAction = useCallback(
        () => getPhaseActionUtil(govt, opportunity, expiryInfo, currentTheme),
        [govt, opportunity, expiryInfo, currentTheme],
    );

  if ((!opportunity && loading) || isTransitioning) {
    return (
      <View style={[styles.center, { backgroundColor: currentTheme.colors.background }]}>
        <ActivityIndicator size="large" color={currentTheme.colors.primary} />
        {checkingExpired && (
          <Text style={{ marginTop: 16, color: currentTheme.colors.textMuted, fontSize: 14, fontWeight: '600' }}>
            Checking archived govt jobs...
          </Text>
        )}
      </View>
    );
  }

  if (!opportunity) {
    return (
      <View style={[styles.center, { backgroundColor: currentTheme.colors.background }]}>
        <Text style={{ color: currentTheme.colors.text }}>Opportunity not found</Text>
      </View>
    );
  }

  return (
    <Screen safe={false}>
      <StatusBar barStyle={currentTheme.mode === 'dark' ? 'light-content' : 'dark-content'} />

      <TopBar
        title={isScrolled ? opportunity.title : undefined}
        showBack
        onBack={handleBack}
        withSafeAreaInset
        rightSlot={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TouchableOpacity
              onPress={handleToggleSave}
              style={styles.controlBtn}
              accessibilityRole="button"
              accessibilityLabel={isSaved(opportunity.id) ? 'Remove from saved' : 'Save opportunity'}
              accessibilityState={{ selected: isSaved(opportunity.id) }}
            >
              <Bookmark
                size={20}
                color={isSaved(opportunity.id) ? currentTheme.colors.primary : currentTheme.colors.text}
                fill={isSaved(opportunity.id) ? currentTheme.colors.primary : 'transparent'}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleOpenShare}
              style={styles.controlBtn}
              accessibilityRole="button"
              accessibilityLabel="Share opportunity"
            >
              <Share2 size={20} color={currentTheme.colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setMenuVisible(true)}
              style={styles.controlBtn}
              accessibilityRole="button"
              accessibilityLabel="More options"
            >
              <MoreVertical size={20} color={currentTheme.colors.text} />
            </TouchableOpacity>
          </View>
        }
      />

      <Animated.ScrollView
        onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { y: scrollY } } }],
            { 
              useNativeDriver: true,
              listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
                const y = event.nativeEvent.contentOffset.y;
                if (y > 20 && !isScrolledRef.current) {
                  isScrolledRef.current = true;
                  setIsScrolled(true);
                } else if (y <= 20 && isScrolledRef.current) {
                  isScrolledRef.current = false;
                  setIsScrolled(false);
                }
              }
            }
        )}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 120 }]}
      >
        <View style={styles.container}>
            {/* Hero Section */}
            <Animated.View style={[styles.hero, { opacity: heroOpacity, transform: [{ translateY: heroTranslateY }, { scale: heroScale }] }]}>
                <LinearGradient
                    colors={[alpha(currentTheme.colors.primary, 0.15), 'transparent']}
                    style={styles.heroGradient}
                />
                <View style={styles.titleRow}>
                    <Reanimated.View sharedTransitionTag={`title-${opportunity.id}`} style={{ flex: 1 }}>
                        <Text 
                            style={[styles.title, { color: currentTheme.colors.text, flex: 1 }]}
                            numberOfLines={2}
                            adjustsFontSizeToFit
                            minimumFontScale={0.7}
                        >
                            {opportunity.title}
                        </Text>
                    </Reanimated.View>
                </View>
                {matchResult && matchResult.reason && matchResult.score !== undefined && matchResult.score > 0 && (
                    <Text style={[
                        styles.matchReasonText,
                        { color: matchResult.isEligible === false ? currentTheme.colors.error : currentTheme.colors.primary }
                    ]}>
                        {matchResult.reason}
                    </Text>
                )}

                <View style={styles.companyAreaContainer}>
                    <TouchableOpacity
                        style={styles.companyArea}
                        onPress={() => navigation.push('CompanyDetail', {
                            companyName: recruitingBody,
                            companyLogoUrl: opportunity.companyLogoUrl ?? undefined,
                            website: opportunity.companyWebsite ?? undefined,
                            currentJob: opportunity
                        })}
                    >
                        <Reanimated.View sharedTransitionTag={`logo-${opportunity.id}`}>
                            <CompanyLogo
                                name={opportunity.company}
                                website={opportunity.companyWebsite}
                                applyLink={opportunity.applyLink}
                                logoUrl={opportunity.companyLogoUrl}
                                size={56}
                                isGovernment={true}
                            />
                        </Reanimated.View>
                        <View style={{ flex: 1, gap: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={[styles.companyName, { color: currentTheme.colors.text }]} numberOfLines={1}>
                                    {recruitingBody}
                                </Text>
                            </View>
                            <View style={styles.badgeRow}>
                                <View style={[styles.typeBadge, { backgroundColor: alpha(currentTheme.colors.primary, 0.1) }]}>
                                    <Text style={[styles.typeText, { color: currentTheme.colors.primary }]}>{getTypeDisplayLabel(opportunity)}</Text>
                                </View>
                                {(opportunity.clicksCount || 0) > 200 && (
                                    <View style={[styles.typeBadge, { backgroundColor: alpha(currentTheme.colors.error, 0.1), borderColor: alpha(currentTheme.colors.error, 0.2), borderWidth: 1 }]}>
                                        <Text style={[styles.typeText, { color: currentTheme.colors.error }]}> Trending</Text>
                                    </View>
                                )}
                                {(() => {
                                  const postedAt = opportunity.postedAt ? new Date(opportunity.postedAt) : null;
                                  if (!postedAt || isNaN(postedAt.getTime())) return null;
                                  const diff = Math.max(0, differenceInCalendarDays(new Date(), postedAt));
                                  const label = diff === 0 ? 'Posted Today' : diff === 1 ? 'Posted 1d Ago' : `Posted ${diff}d Ago`;
                                  return (
                                    <View style={[styles.verifiedBadge, { backgroundColor: alpha(currentTheme.colors.primary, 0.05) }]}>
                                        <Text style={[styles.typeText, { color: currentTheme.colors.primary, fontSize: 9 }]}>{label}</Text>
                                    </View>
                                  );
                                })()}
                                {(() => {
                                    const isReferral = !!opportunity.referredByUsername;
                                    const sharedBy = opportunity.referredByUsername || opportunity.user?.username || opportunity.rawIngestions?.[0]?.creator?.username;
                                    if (!sharedBy) return null;
                                    
                                    // Use a darker yellow/orange for light mode or fallback to primary if yellow is completely unreadable
                                    const warningColor = currentTheme.mode === 'dark' ? currentTheme.colors.warning : /* exempt: light-mode contrast amber; light warning token fails at badge size */ '#A16207';
                                    const badgeColor = isReferral ? currentTheme.colors.success : warningColor;
                                    const badgeText = isReferral ? `Referred by @${sharedBy}` : `Shared by @${sharedBy}`;
                                    return (
                                        <View style={[styles.verifiedBadge, { backgroundColor: alpha(badgeColor, 0.1), borderColor: alpha(badgeColor, 0.2), borderWidth: 1 }]}>
                                            <Text style={[styles.typeText, { color: badgeColor, fontSize: 9 }]}>{badgeText}</Text>
                                        </View>
                                    );
                                })()}
                            </View>
                        </View>
                    </TouchableOpacity>
                    {!isAnonymous && (
                        <TouchableOpacity
                            onPress={() => {
                                const companyKey = opportunity.companyWebsite || opportunity.company;
                                isFollowing('COMPANY', companyKey) ? unfollow('COMPANY', companyKey) : follow('COMPANY', companyKey);
                            }}
                            style={[
                                styles.followButton,
                                {
                                    backgroundColor: isFollowing('COMPANY', opportunity.companyWebsite || opportunity.company) 
                                        ? currentTheme.colors.primary 
                                        : alpha(currentTheme.colors.primary, 0.1),
                                }
                            ]}
                        >
                            <Text style={[
                                styles.followButtonText, 
                                { 
                                    color: isFollowing('COMPANY', opportunity.companyWebsite || opportunity.company) 
                                        ? currentTheme.colors.background 
                                        : currentTheme.colors.primary 
                                }
                            ]}>
                                {isFollowing('COMPANY', opportunity.companyWebsite || opportunity.company) ? 'Following' : 'Follow'}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>
            </Animated.View>

            {/* Momentum Stats */}
            <Animated.View style={{ opacity: fadeAnim1, transform: [{ translateY: fadeAnim1.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                <SurfaceCard style={[styles.momentumBar, { backgroundColor: alpha(currentTheme.colors.text, 0.02), marginBottom: expiryInfo ? SPACING.sm : SPACING.xl }]}>
                <View style={styles.momentumItem}>
                    <Eye size={16} color={currentTheme.colors.primary} />
                    <Text style={[styles.momentumText, { color: currentTheme.colors.text }]}>
                        <Text style={{ color: currentTheme.colors.textMuted }}>Views</Text> {opportunity.clicksCount || 0}
                    </Text>
                </View>
                <View style={[styles.momentumDivider, { backgroundColor: currentTheme.colors.border }]} />
                <View style={styles.momentumItem}>
                    <Briefcase size={16} color={currentTheme.colors.success} />
                    <Text style={[styles.momentumText, { color: currentTheme.colors.text }]}>
                        <Text style={{ color: currentTheme.colors.textMuted }}>Applied</Text> {opportunity.appliedCount || 0}
                    </Text>
                </View>
                </SurfaceCard>
            </Animated.View>

            {expiryInfo && (
                <Animated.View style={{ opacity: fadeAnim2, transform: [{ translateY: fadeAnim2.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.xl, gap: 6 }}>
                        <Clock size={14} color={expiryInfo.color} />
                        <Text style={{ fontSize: mScale(13), fontWeight: '600', color: expiryInfo.color }}>
                            {expiryInfo.type === 'EXPIRED' ? 'This opportunity is expired' : `This opportunity ${expiryInfo.label}`}
                        </Text>
                    </View>
                </Animated.View>
            )}

            {/* Eligibility Status Card */}
            {opportunity && (
              <Animated.View style={{ opacity: fadeAnim1, transform: [{ translateY: fadeAnim1.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                <SurfaceCard 
                  style={{ 
                    padding: 16, 
                    marginBottom: SPACING.xl, 
                    borderWidth: 1, 
                    borderColor: matchResult?.isEligible 
                      ? alpha(currentTheme.colors.success, 0.2) 
                      : matchResult?.reason?.includes('required') || matchResult?.reason?.includes('Complete profile') || matchResult?.reason?.includes('Date of birth') || matchResult?.reason?.includes('Home state')
                        ? alpha(currentTheme.colors.warning, 0.2) 
                        : alpha(currentTheme.colors.error, 0.2),
                    backgroundColor: matchResult?.isEligible 
                      ? alpha(currentTheme.colors.success, 0.03) 
                      : matchResult?.reason?.includes('required') || matchResult?.reason?.includes('Complete profile') || matchResult?.reason?.includes('Date of birth') || matchResult?.reason?.includes('Home state')
                        ? alpha(currentTheme.colors.warning, 0.03) 
                        : alpha(currentTheme.colors.error, 0.03),
                    borderRadius: 16,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View 
                      style={{ 
                        width: 36, 
                        height: 36, 
                        borderRadius: 18, 
                        alignItems: 'center', 
                        justifyContent: 'center',
                        backgroundColor: matchResult?.isEligible 
                          ? alpha(currentTheme.colors.success, 0.1) 
                          : matchResult?.reason?.includes('required') || matchResult?.reason?.includes('Complete profile') || matchResult?.reason?.includes('Date of birth') || matchResult?.reason?.includes('Home state')
                            ? alpha(currentTheme.colors.warning, 0.1) 
                            : alpha(currentTheme.colors.error, 0.1),
                      }}
                    >
                      {matchResult?.isEligible ? (
                        <Check size={20} color={currentTheme.colors.success} strokeWidth={3} />
                      ) : matchResult?.reason?.includes('required') || matchResult?.reason?.includes('Complete profile') || matchResult?.reason?.includes('Date of birth') || matchResult?.reason?.includes('Home state') ? (
                        <AlertCircle size={20} color={currentTheme.colors.warning} strokeWidth={2.5} />
                      ) : (
                        <AlertCircle size={20} color={currentTheme.colors.error} strokeWidth={2.5} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: mScale(15), fontWeight: '900', color: currentTheme.colors.text }}>
                        {matchResult?.isEligible ? 'Eligible to Apply' : 'Not Eligible'}
                      </Text>
                      <Text style={{ fontSize: mScale(13), color: currentTheme.colors.textMuted, marginTop: 2, lineHeight: 18 }}>
                        {matchResult?.reason}
                      </Text>
                    </View>
                    {!matchResult?.isEligible && (matchResult?.reason?.includes('required') || matchResult?.reason?.includes('Complete profile') || matchResult?.reason?.includes('Date of birth') || matchResult?.reason?.includes('Home state')) && (
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                          if (matchResult.reason.includes('Date of birth') || matchResult.reason.includes('Home state')) {
                            navigation.navigate('EditDemographics');
                          } else {
                            navigation.navigate('CareerProfile');
                          }
                        }}
                        style={{
                          backgroundColor: alpha(currentTheme.colors.primary, 0.08),
                          paddingVertical: 6,
                          paddingHorizontal: 12,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: currentTheme.colors.primary }}>
                          Fix Info
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </SurfaceCard>
              </Animated.View>
            )}

            {/* MetaGrid (2-col): vacancies, pay level, fee, apply mode (govt fields as already data-bound) */}
            {govt && (
                <Animated.View style={{ opacity: fadeAnim2, transform: [{ translateY: fadeAnim2.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <SurfaceCard style={styles.detailCard}>
                        <View style={styles.detailRow}>
                            <View style={styles.detailItemHalf}>
                                <Users size={20} color={currentTheme.colors.primary} />
                                <View style={styles.detailContent}>
                                    <Text style={[styles.detailLabel, { color: currentTheme.colors.textMuted }]}>Vacancies</Text>
                                    <Text style={[styles.detailValue, { color: currentTheme.colors.text }]}>
                                        {govt.vacancyCount ? govt.vacancyCount.toLocaleString('en-IN') : 'N/A'}
                                    </Text>
                                </View>
                            </View>
                            <View style={[styles.detailDividerVertical, { backgroundColor: currentTheme.colors.border }]} />
                            <View style={styles.detailItemHalf}>
                                <IndianRupee size={20} color={currentTheme.colors.primary} />
                                <View style={styles.detailContent}>
                                    <Text style={[styles.detailLabel, { color: currentTheme.colors.textMuted }]}>Pay Level</Text>
                                    <Text style={[styles.detailValue, { color: currentTheme.colors.text }]}>
                                        {govt.payLevel ? `Level ${govt.payLevel}` : 'Standard'}
                                    </Text>
                                </View>
                            </View>
                        </View>

                        <View style={[styles.detailDivider, { backgroundColor: currentTheme.colors.border }]} />

                        <View style={styles.detailRow}>
                            <View style={styles.detailItemHalf}>
                                <Clock size={20} color={currentTheme.colors.primary} />
                                <View style={styles.detailContent}>
                                    <Text style={[styles.detailLabel, { color: currentTheme.colors.textMuted }]}>General Fee</Text>
                                    <Text style={[styles.detailValue, { color: currentTheme.colors.text }]}>
                                        {govt.applicationFee ? `₹${govt.applicationFee}` : 'Exempt'}
                                    </Text>
                                </View>
                            </View>
                            <View style={[styles.detailDividerVertical, { backgroundColor: currentTheme.colors.border }]} />
                            <View style={styles.detailItemHalf}>
                                <Briefcase size={20} color={currentTheme.colors.primary} />
                                <View style={styles.detailContent}>
                                    <Text style={[styles.detailLabel, { color: currentTheme.colors.textMuted }]}>Apply Mode</Text>
                                    <Text style={[styles.detailValue, { color: currentTheme.colors.text }]}>
                                        {govt.applicationMode || 'Online'}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    </SurfaceCard>
                </Animated.View>
            )}

            {opportunity.description && (
                <Animated.View style={{ opacity: fadeAnim3, transform: [{ translateY: fadeAnim3.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <Section title="About">
                        <SurfaceCard style={styles.descCard}>
                            <RichText
                                text={opportunity.description}
                                style={[styles.description, { color: currentTheme.colors.textMuted }]}
                                linkStyle={{ color: accent }}
                            />
                        </SurfaceCard>
                    </Section>
                </Animated.View>
            )}

            {opportunity.requiredSkills && opportunity.requiredSkills.length > 0 && (
                <Animated.View style={{ opacity: fadeAnim3, transform: [{ translateY: fadeAnim3.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <Section title="Skills">
                        <SurfaceCard style={styles.descCard}>
                            <View style={styles.tagCloud}>
                                {opportunity.requiredSkills.map((skill, index) => (
                                    <TouchableOpacity
                                        key={`${skill}-${index}`}
                                        onPress={() => navigation.push('SkillSearch', { skill })}
                                        style={[styles.skillTag, { backgroundColor: alpha(currentTheme.colors.text, 0.04), borderColor: alpha(currentTheme.colors.border, 0.3) }]}
                                    >
                                        <Text style={[styles.skillTagText, { color: currentTheme.colors.text }]}>
                                            {toTitleCase(skill)}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </SurfaceCard>
                    </Section>
                </Animated.View>
            )}

            {/* Combined Scrolling Sections */}
            {govt && (
                <Animated.View style={{ opacity: fadeAnim3, transform: [{ translateY: fadeAnim3.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <GovtOverviewSection
                      govtData={govt}
                      opportunity={opportunity}
                      expiryInfo={expiryInfo}
                    />

                    {/* Salary, Benefits & Career Path Summary */}
                    {(govt.basicPay || govt.payLevel) && (
                      <Section title="Salary, Benefits & Career Path">
                        <SurfaceCard style={{ padding: 16, gap: 12 }}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: currentTheme.colors.textMuted, textTransform: 'uppercase' }}>
                            Pay Scale & Structure
                          </Text>
                          <View style={{ gap: 4 }}>
                            {govt.basicPay ? (
                              <Text style={{ fontSize: 18, fontWeight: '900', color: currentTheme.colors.text }}>
                                ₹{govt.basicPay.toLocaleString('en-IN')}/ Month <Text style={{ fontSize: 13, fontWeight: '500', color: currentTheme.colors.textMuted }}>(Basic Pay)</Text>
                              </Text>
                            ) : null}
                            {govt.payLevel ? (
                              <Text style={{ fontSize: 13, fontWeight: '700', color: currentTheme.colors.textMuted }}>
                                Pay Level: {govt.payLevel}
                              </Text>
                            ) : null}
                          </View>
                        </SurfaceCard>
                      </Section>
                    )}

                    <GovtVacanciesSection
                      govtData={govt}
                      vacancyTableData={vacancyTableData}
                      navigation={navigation}
                    />

                    <GovtPatternSection
                      govtData={govt}
                      expandedSubjects={expandedSubjects}
                      setExpandedSubjects={setExpandedSubjects}
                    />

                    <GovtResourcesSection
                      govtData={govt}
                      opportunity={opportunity}
                      checkedDocuments={checkedDocuments}
                      setCheckedDocuments={setCheckedDocuments}
                      expandedFaqs={expandedFaqs}
                      setExpandedFaqs={setExpandedFaqs}
                    />
                </Animated.View>
            )}


            {similarOpportunities.length > 0 && (
                <Animated.View style={{ opacity: fadeAnim5, transform: [{ translateY: fadeAnim5.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                    <Section title="Discover More Like This">
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.similarList}
                        >
                            {similarOpportunities.map((item) => (
                                <TouchableOpacity
                                    key={item.id}
                                    style={[styles.similarCard, { backgroundColor: alpha(currentTheme.colors.text, 0.02), borderColor: alpha(currentTheme.colors.border, 0.1) }]}
                                    onPress={() => {
                                        navigation.push('JobDetail', { opportunity: item, opportunityId: item.id });
                                    }}
                                >
                                    <CompanyLogo
                                        name={item.company}
                                        website={item.companyWebsite}
                                        applyLink={item.applyLink}
                                        logoUrl={item.companyLogoUrl}
                                        size={32}
                                        isGovernment={isGovernmentOpportunity(item)}
                                    />
                                    <View style={styles.similarText}>
                                        <Text style={[styles.similarTitle, { color: currentTheme.colors.text }]} numberOfLines={1}>{item.title}</Text>
                                        <Text style={[styles.similarCompany, { color: currentTheme.colors.textMuted }]} numberOfLines={1}>{item.company}</Text>
                                    </View>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </Section>
                </Animated.View>
            )}

            <CommentSection opportunityId={opportunity.id} />

            <Animated.View style={{ opacity: fadeAnim6, transform: [{ translateY: fadeAnim6.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}>
                <Section title="Stay Updated">
                    <SurfaceCard style={styles.notifyCard}>
                        <View style={styles.notifyContent}>
                            <View style={styles.notifyText}>
                                <Text style={[styles.notifyTitle, { color: currentTheme.colors.text }]}>Alert me for similar roles</Text>
                                <Text style={[styles.notifyDesc, { color: currentTheme.colors.textMuted }]}>Get instant pings when roles at {opportunity.company} or similar match your profile.</Text>
                            </View>
                            <TouchableOpacity
                                style={[
                                    styles.notifyBtn,
                                    {
                                        backgroundColor: isFollowingCompany
                                            ? currentTheme.colors.primary
                                            : alpha(currentTheme.colors.primary, 0.1)
                                    }
                                ]}
                                onPress={async () => {
                                    if (isAnonymous) {
                                        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                                        showToast('Please sign in to follow companies and get alerts', 'info');
                                        navigation.navigate('Auth');
                                        return;
                                    }
                                    const companyKey = opportunity.companyWebsite || opportunity.company;
                                    try {
                                        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                        if (isFollowingCompany) {
                                            const success = await unfollow('COMPANY', companyKey);
                                            if (success) {
                                                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                                                showToast(`Alerts disabled for ${opportunity.company}`, 'success');
                                            } else {
                                                showToast('Failed to disable alerts', 'error');
                                            }
                                        } else {
                                            const success = await follow('COMPANY', companyKey);
                                            if (success) {
                                                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                                                showToast(`Alerts enabled for ${opportunity.company}!`, 'success');
                                            } else {
                                                showToast('Failed to enable alerts', 'error');
                                            }
                                        }
                                    } catch (err) {
                                        console.error('Failed to toggle company follow:', err);
                                        showToast('Failed to toggle company alerts', 'error');
                                    }
                                }}
                            >
                                <Bell
                                    size={18}
                                    color={isFollowingCompany ? currentTheme.colors.background : currentTheme.colors.primary}
                                    fill={isFollowingCompany ? currentTheme.colors.background : 'none'}
                                />
                            </TouchableOpacity>
                        </View>
                    </SurfaceCard>
                </Section>
            </Animated.View>
        </View>
      </Animated.ScrollView>

      {/* Sticky bottom action bar: Save, Apply phase action (primary flex), Share */}
      {(() => {
        const phaseAction = getPhaseAction();
        return (
          <View
            style={[
              styles.stickyActionBar,
              {
                backgroundColor: currentTheme.colors.elevated,
                borderTopColor: currentTheme.colors.borderHairline,
                paddingBottom: Math.max(insets.bottom, SPACING.sm),
              },
            ]}
          >
            <TouchableOpacity
              onPress={handleToggleSave}
              style={[styles.stickyIconBtn, { backgroundColor: currentTheme.colors.surfaceMuted, borderColor: currentTheme.colors.borderHairline }]}
              accessibilityRole="button"
              accessibilityLabel={isSaved(opportunity.id) ? 'Remove from saved' : 'Save opportunity'}
              accessibilityState={{ selected: isSaved(opportunity.id) }}
            >
              <Bookmark
                size={20}
                color={isSaved(opportunity.id) ? currentTheme.colors.primary : currentTheme.colors.text}
                fill={isSaved(opportunity.id) ? currentTheme.colors.primary : 'transparent'}
              />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.9}
              disabled={!phaseAction.enabled}
              style={[
                styles.stickyApplyBtn,
                {
                  backgroundColor: phaseAction.enabled ? accent : phaseAction.color,
                  opacity: phaseAction.enabled && phaseAction.url ? 1 : 0.7,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={phaseAction.label}
              accessibilityState={{ disabled: !phaseAction.enabled || !phaseAction.url }}
              onPress={async () => {
                  if (phaseAction.url) {
                      void openExternalURL(phaseAction.url);
                  }
              }}
            >
              <Text
                style={[styles.stickyApplyText, { color: phaseAction.enabled ? accentInk : currentTheme.colors.background }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {phaseAction.label}
              </Text>
              <ExternalLink size={18} color={phaseAction.enabled ? accentInk : currentTheme.colors.background} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleOpenShare}
              style={[styles.stickyIconBtn, { backgroundColor: currentTheme.colors.surfaceMuted, borderColor: currentTheme.colors.borderHairline }]}
              accessibilityRole="button"
              accessibilityLabel="Share opportunity"
            >
              <Share2 size={20} color={currentTheme.colors.text} />
            </TouchableOpacity>
          </View>
        );
      })()}

      <ReportActionSheet
          ref={reportSheetRef}
          onReport={async (label) => {
              // Map UI labels to API FeedbackReason
              const labelMap: Record<string, FeedbackReason> = {
                'Expired / Closed Opportunity': FeedbackReason.EXPIRED,
                'Inaccurate Information': FeedbackReason.INACCURATE,
                'Broken or Suspicious Link': FeedbackReason.LINK_BROKEN,
                'Spam or Scam Post': FeedbackReason.SPAM,
                'Duplicate Entry': FeedbackReason.DUPLICATE,
              };

              const reason = labelMap[label] || FeedbackReason.OTHER;
              const success = await reportToApi(reason);
              
              if (success) {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                showSuccess('Opportunity reported. Thank you for helping the community!');
              }
          }}
      />

      <TrackerStatusSheet
          ref={trackerSheetRef}
          opportunity={opportunity}
          currentStatus={getStatus(opportunity.id)}
          onSelect={handleStatusSelect}
      />



      <PremiumActionSheet visible={menuVisible} onClose={() => setMenuVisible(false)}>
        <View style={styles.menuContainer}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => {
              setMenuVisible(false);
              setTimeout(() => {
                openTrackerSheet();
              }, 250);
            }}
          >
            <LayoutDashboard size={mScale(20)} color={isTracking(opportunity.id) ? currentTheme.colors.success : currentTheme.colors.text} />
            <Text style={[styles.menuItemText, { color: currentTheme.colors.text }]}>
              {isTracking(opportunity.id) ? 'Track Application Status' : 'Add to Job Tracker'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuItem, { borderTopWidth: 1, borderTopColor: alpha(currentTheme.colors.border, 0.05) }]}
            onPress={() => {
              setMenuVisible(false);
              setTimeout(() => {
                handleToggleSave();
              }, 250);
            }}
          >
            <Bookmark size={mScale(20)} color={isSaved(opportunity.id) ? currentTheme.colors.primary : currentTheme.colors.text} fill={isSaved(opportunity.id) ? currentTheme.colors.primary : 'transparent'} />
            <Text style={[styles.menuItemText, { color: currentTheme.colors.text }]}>
              {isSaved(opportunity.id) ? 'Remove from Saves' : 'Save Opportunity'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuItem, { borderTopWidth: 1, borderTopColor: alpha(currentTheme.colors.border, 0.05) }]}
            onPress={() => {
              setMenuVisible(false);
              setTimeout(() => {
                handleOpenShare();
              }, 250);
            }}
          >
            <Share2 size={mScale(20)} color={currentTheme.colors.text} />
            <Text style={[styles.menuItemText, { color: currentTheme.colors.text }]}>
              Share Opportunity
            </Text>
          </TouchableOpacity>
 
          <TouchableOpacity
            style={[styles.menuItem, { borderTopWidth: 1, borderTopColor: alpha(currentTheme.colors.border, 0.05) }]}
            onPress={() => {
              setMenuVisible(false);
              setTimeout(() => {
                handleReport();
              }, 250);
            }}
          >
            <Flag size={mScale(20)} color={currentTheme.colors.error} />
            <Text style={[styles.menuItemText, { color: currentTheme.colors.error }]}>
              Report Job Listing
            </Text>
          </TouchableOpacity>
        </View>
      </PremiumActionSheet>
    </Screen>
  );
});

const styles = StyleSheet.create({
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    controlBtn: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    scrollContent: {
        paddingBottom: 150,
        paddingTop: SPACING.sm,
    },
    iconBtn: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    container: {
        paddingHorizontal: 20,
    },
    backBtn: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: -10,
    },
    hero: {
        marginBottom: 32,
        marginTop: 12,
        paddingTop: 20,
    },
    heroGradient: {
        position: 'absolute',
        top: -100,
        left: -20,
        right: -20,
        height: 400,
        zIndex: -1,
    },
    badgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
    },
    typeBadge: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
    },
    typeText: {
        fontSize: 11,
        fontWeight: '500',
        letterSpacing: 0.5,
    },
    verifiedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 16,
    },
    title: {
        fontSize: 28,
        fontWeight: '800',
        letterSpacing: -0.5,
        lineHeight: 34,
    },
    matchIndicator: {
        width: mScale(52),
        height: mScale(52),
        borderRadius: 26,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 4,
    },
    matchScore: {
        fontSize: mScale(16),
        fontWeight: '900',
    },
    matchLabel: {
        fontSize: mScale(9),
        fontWeight: '800',
        marginTop: -2,
    },
    matchReasonText: {
        fontSize: mScale(12),
        fontWeight: '700',
        marginTop: 8,
        letterSpacing: 0.3,
    },
    companyArea: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 16,
        flex: 1,
    },
    companyAreaContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginTop: 20,
    },
    followButton: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
    },
    followButtonText: {
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    companyName: {
        fontSize: mScale(18),
        fontWeight: '600',
    },
    momentumBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: SPACING.md,
        paddingHorizontal: SPACING.md,
        marginBottom: SPACING.xl,
    },
    momentumItem: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACING.sm,
    },
    momentumText: {
        ...TYPOGRAPHY.label,
        color: 'inherit', // Fallback for color management
    },
    momentumDivider: {
        width: 1,
        height: 16,
        opacity: 0.1,
    },
    detailCard: {
        borderRadius: 16,
        padding: 4,
        marginBottom: 24,
    },
    detailItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        gap: 16,
    },
    detailItemHalf: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        gap: 12,
    },
    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    detailContent: {
        flex: 1,
    },
    detailLabel: {
        ...TYPOGRAPHY.label,
        marginBottom: 2,
    },
    detailValue: {
        ...TYPOGRAPHY.value,
        lineHeight: 18,
    },
    detailDivider: {
        height: 1,
        width: '100%',
        opacity: 0.05,
    },
    detailDividerVertical: {
        width: 1,
        height: '60%',
        opacity: 0.1,
    },
    descCard: {
        padding: 20,
    },
    description: {
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '500',
    },
    trustCard: {
        padding: 20,
    },
    trustRow: {
        flexDirection: 'row',
        gap: 16,
    },
    trustTitle: {
        fontSize: 15,
        fontWeight: '800',
    },
    trustDesc: {
        fontSize: 12,
        fontWeight: '500',
        marginTop: 2,
    },
    fabContainer: {
        position: 'absolute',
        right: 20,
        alignItems: 'flex-end',
        zIndex: 1000,
    },
    applyFab: {
        height: 56,
        borderRadius: 28,
        width: '100%',
    },
    applyFabText: {
        fontSize: 16,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    fabIconWrapper: {
        position: 'absolute',
        right: 18,
        top: 18,
    },
    stickyActionBar: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1000,
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.sm,
        paddingHorizontal: 20,
        paddingTop: SPACING.sm,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    stickyIconBtn: {
        width: 48,
        height: 52,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    stickyApplyBtn: {
        flex: 1,
        height: 52,
        borderRadius: 9999,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACING.sm,
        paddingHorizontal: SPACING.md,
    },
    stickyApplyText: {
        fontSize: 16,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    similarList: {
        gap: 12,
        paddingRight: 40,
    },
    similarCard: {
        width: 220,
        padding: 16,
        borderRadius: 20,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    similarText: {
        flex: 1,
    },
    similarTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    similarCompany: {
        fontSize: 11,
        fontWeight: '600',
        marginTop: 2,
    },
    notifyCard: {
        padding: 20,
        borderRadius: 16,
    },
    notifyContent: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },
    notifyText: {
        flex: 1,
    },
    notifyTitle: {
        fontSize: 15,
        fontWeight: '800',
    },
    notifyDesc: {
        fontSize: 12,
        fontWeight: '500',
        marginTop: 4,
        lineHeight: 18,
    },
    notifyBtn: {
        width: 44,
        height: 44,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    requirementCard: {
        padding: 24,
        borderRadius: 16,
    },
    reqRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },
    reqIcon: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reqLabel: {
        ...TYPOGRAPHY.label,
        marginBottom: 2,
    },
    reqValue: {
        ...TYPOGRAPHY.value,
    },
    skillSection: {
        marginTop: 20,
        paddingTop: 20,
    },
    tagCloud: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    skillTag: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
    },
    skillTagText: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    walkInCard: {
        padding: 24,
        borderRadius: 16,
        borderWidth: 1.5,
    },
    walkInHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        marginBottom: 16,
    },
    walkInIcon: {
        width: 44,
        height: 44,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    walkInTitle: {
        fontSize: 16,
        fontWeight: '800',
    },
    walkInSub: {
        fontSize: 12,
        fontWeight: '600',
        marginTop: 2,
    },
    venueDates: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 16,
    },
    dateChip: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
    },
    dateText: {
        fontSize: 11,
        fontWeight: '700',
    },

    govtCard: {
        padding: 24,
        borderRadius: 16,
    },
    govtHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 20,
    },
    govtTitle: {
        fontSize: 18,
        fontWeight: '800',
    },
    govtInfoRow: {
        flexDirection: 'row',
        gap: 24,
        marginBottom: 20,
    },
    govtInfoItem: {
        flex: 1,
    },
    govtLabel: {
        ...TYPOGRAPHY.label,
        marginBottom: 4,
    },
    govtValue: {
        ...TYPOGRAPHY.value,
    },
    govtFeeBox: {
        padding: 16,
        borderRadius: 16,
        marginBottom: 20,
    },
    govtVacancyItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 12,
        borderRadius: 12,
    },
    govtVacancyPost: {
        fontSize: 13,
        fontWeight: '700',
        flex: 1,
        marginRight: 8,
    },
    govtVacancyCount: {
        fontSize: 12,
        fontWeight: '800',
    },
    govtExamRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 4,
    },
    govtExamLabel: {
        fontSize: 12,
        fontWeight: '700',
    },
    govtExamValue: {
        fontSize: 12,
        fontWeight: '700',
    },
    govtLink: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingVertical: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderStyle: 'dashed',
    },
    govtLinkText: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    perksBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 24,
    },
    perksText: {
        fontSize: 13,
        fontWeight: '400',
        letterSpacing: 0.2,
        flex: 1,
    },
    timelineCard: {
        padding: 24,
        borderRadius: 16,
    },
    timelineItem: {
        flexDirection: 'row',
        gap: 16,
        paddingBottom: 20,
    },
    timelineMarker: {
        alignItems: 'center',
        width: 12,
    },
    timelineDot: {
        width: 12,
        height: 12,
        borderRadius: 6,
        zIndex: 2,
    },
    timelineLine: {
        width: 2,
        flex: 1,
        marginTop: 4,
    },
    timelineContent: {
        flex: 1,
        marginTop: -2,
    },
    timelineTitle: {
        fontSize: 14,
        fontWeight: '800',
        marginBottom: 4,
    },
    timelineDate: {
        fontSize: 12,
        fontWeight: '600',
        marginBottom: 8,
    },
    timelineNotes: {
        fontSize: 13,
        lineHeight: 18,
        fontWeight: '500',
    },
    selectionCard: {
        padding: 24,
        borderRadius: 16,
    },
    selectionText: {
        fontSize: 14,
        lineHeight: 22,
        fontWeight: '400',
    },
    staticControls: {
        position: 'absolute',
        left: 20,
        right: 20,
        zIndex: 200,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    stickyHeader: {
        zIndex: 300,
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
    statusBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        marginBottom: 16,
        borderWidth: 1,
    },
    statusBannerText: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    expiryBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    expiryBadgeText: {
        fontSize: 9,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    menuContainer: {
        paddingVertical: 8,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 16,
        paddingHorizontal: 8,
        gap: 12,
    },
    menuItemText: {
        fontSize: 16,
        fontWeight: '600',
    },
    shareSheetContent: {
        flex: 1,
        paddingHorizontal: 24,
        paddingTop: 8,
    },
    shareSheetTitle: {
        fontSize: 20,
        fontWeight: '900',
        letterSpacing: -0.5,
    },
    shareSheetSubtitle: {
        fontSize: 14,
        marginTop: 4,
        opacity: 0.7,
        marginBottom: 24,
    },
    shareGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 4,
        rowGap: 22,
    },
    shareItem: {
        alignItems: 'center',
        width: '22%',
        gap: 6,
    },
    shareIconBox: {
        width: 58,
        height: 58,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    shareItemLabel: {
        fontSize: 11,
        fontWeight: '700',
        textAlign: 'center',
        width: '100%',
    },
    logoContainer: {
        width: mScale(80),
        height: mScale(80),
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 3,
    },
    // Redesigned Government Layout Styles
    tabBar: {
        flexDirection: 'row',
        borderBottomWidth: 1,
        marginBottom: 16,
        paddingHorizontal: 4,
    },
    tabItem: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    tabLabel: {
        fontSize: 12,
        fontWeight: '700',
    },
    tabLabelActive: {
        fontWeight: '900',
    },
    tabContentContainer: {
        gap: 16,
    },
    feeCard: {
        padding: 16,
        borderRadius: 16,
    },
    feeTable: {
        width: '100%',
    },
    feeRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 12,
    },
    feeCellLabel: {
        fontSize: 13,
        fontWeight: '700',
    },
    feeCellValue: {
        fontSize: 13,
        fontWeight: '800',
    },
    warningCard: {
        padding: 16,
        borderRadius: 16,
    },
    warningTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    warningContent: {
        fontSize: 12,
        lineHeight: 18,
    },
    postCard: {
        padding: 16,
        borderRadius: 16,
        gap: 10,
    },
    postTitle: {
        fontSize: 15,
        fontWeight: '900',
    },
    postVacancyBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        alignSelf: 'flex-start',
    },
    postVacancyText: {
        fontSize: 10,
        fontWeight: '800',
    },
    postDept: {
        fontSize: 12,
        fontWeight: '600',
    },
    postDetailsRow: {
        flexDirection: 'row',
        borderTopWidth: 1,
        paddingTop: 10,
        gap: 12,
    },
    postDetailCol: {
        flex: 1,
    },
    postDetailLabel: {
        fontSize: 9,
        fontWeight: '700',
        marginBottom: 2,
    },
    postDetailVal: {
        fontSize: 11,
        fontWeight: '800',
    },
    postQualBox: {
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 4,
    },
    stagesCard: {
        padding: 16,
        borderRadius: 16,
    },
    stagesRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    stageNode: {
        alignItems: 'center',
        flex: 1,
    },
    stageIconBox: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    stageName: {
        fontSize: 11,
        fontWeight: '800',
        textAlign: 'center',
    },
    stageQualifying: {
        fontSize: 9,
        fontWeight: '800',
        marginTop: 2,
    },
    stageLinkLine: {
        height: 2,
        flex: 1,
        marginHorizontal: -6,
        opacity: 0.1,
    },
    tierCard: {
        padding: 16,
        borderRadius: 16,
    },
    tierHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    tierTitle: {
        fontSize: 15,
        fontWeight: '900',
    },
    tierSubtitle: {
        fontSize: 11,
        fontWeight: '700',
        marginTop: 2,
    },
    tierStatsRow: {
        flexDirection: 'row',
        gap: 16,
        marginBottom: 12,
    },
    tierStatCol: {
        flex: 1,
    },
    tierStatLabel: {
        fontSize: 9,
        fontWeight: '700',
        marginBottom: 2,
    },
    tierStatVal: {
        fontSize: 12,
        fontWeight: '900',
    },
    subjectContainer: {
        borderWidth: 1,
        borderRadius: 10,
        overflow: 'hidden',
    },
    subjectHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        justifyContent: 'space-between',
    },
    subjectTitle: {
        fontSize: 12,
        fontWeight: '800',
    },
    subjectContent: {
        padding: 12,
        borderTopWidth: 1,
        borderTopColor: 'rgba(0,0,0,0.03)',
    },
    syllabusChipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    syllabusChip: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
    },
    syllabusChipText: {
        fontSize: 10,
        fontWeight: '800',
    },
    checklistCard: {
        padding: 16,
        borderRadius: 16,
    },
    checklistItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    checkboxCircle: {
        width: 18,
        height: 18,
        borderRadius: 9,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    checklistText: {
        fontSize: 12,
        fontWeight: '700',
        flex: 1,
    },
    regionsCard: {
        padding: 16,
        borderRadius: 16,
    },
    regionTable: {
        width: '100%',
    },
    regionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
    },
    regionHeaderRow: {
        borderBottomWidth: 1,
        paddingBottom: 8,
        marginBottom: 8,
    },
    regionHeaderCell: {
        fontSize: 11,
        fontWeight: '800',
    },
    regionCell: {
        fontSize: 11,
        fontWeight: '700',
    },
    resourceGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        rowGap: 12,
        columnGap: 12,
        justifyContent: 'space-between',
    },
    resourceLinkBtn: {
        width: '48%',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: 'center',
        gap: 6,
    },
    resourceLinkText: {
        fontSize: 11,
        fontWeight: '800',
        textAlign: 'center',
    },
    // New Dynamic Gov Styles
    tableContainer: {
        flexDirection: 'column',
        minWidth: '100%',
    },
    tableHeaderRow: {
        flexDirection: 'row',
        borderBottomWidth: 1.5,
        paddingVertical: 10,
    },
    tableHeaderCell: {
        justifyContent: 'center',
        paddingHorizontal: 8,
    },
    tableHeaderCellText: {
        fontSize: 11,
        fontWeight: '800',
    },
    tableBodyRow: {
        flexDirection: 'row',
        borderBottomWidth: 1,
        paddingVertical: 12,
    },
    tableBodyCell: {
        justifyContent: 'center',
        paddingHorizontal: 8,
    },
    tableBodyCellText: {
        fontSize: 12,
        lineHeight: 16,
    },
    physicalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 4,
    },
    physicalLabel: {
        fontSize: 12,
        fontWeight: '600',
    },
    physicalValue: {
        fontSize: 12,
        fontWeight: '700',
        textAlign: 'right',
        maxWidth: '60%',
    },
    promotionItemRow: {
        flexDirection: 'row',
        paddingBottom: 16,
    },
    promotionTimelineCol: {
        alignItems: 'center',
        marginRight: 12,
        width: 24,
    },
    promotionBadge: {
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2,
    },
    promotionLine: {
        width: 2,
        flex: 1,
        marginTop: 4,
        opacity: 0.15,
    },
    promotionContentCol: {
        flex: 1,
        justifyContent: 'center',
    },
    promotionStepTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    tipDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
});

export default GovtJobDetailScreen;
