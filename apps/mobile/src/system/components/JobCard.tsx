import React, { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CompanyLogo } from '@fresherflow/ui/src/CompanyLogo';
import { Opportunity } from '@fresherflow/types';
import Bookmark from 'lucide-react-native/dist/esm/icons/bookmark';
import ExternalLink from 'lucide-react-native/dist/esm/icons/external-link';
import IndianRupee from 'lucide-react-native/dist/esm/icons/indian-rupee';
import MoreHorizontal from 'lucide-react-native/dist/esm/icons/ellipsis';
import Zap from 'lucide-react-native/dist/esm/icons/zap';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { useTheme } from '@/contexts/ThemeContext';
import { formatSalary } from '@/utils/formatters';
import { haptic } from '@/utils/haptics';
import { RichText } from '@/utils/richText';
import { getTypeDisplayLabel } from '@/utils/taxonomy';

export interface JobCardProps {
  opportunity: Opportunity & { matchScore?: number; isEligible?: boolean };
  isSaved?: boolean;
  onPress: (opportunity: Opportunity) => void;
  onSave: (opportunity: Opportunity) => void;
  onApply: (opportunity: Opportunity) => void;
  onOverflow?: (opportunity: Opportunity) => void;
}

const READ_MORE_THRESHOLD = 120;

function postedRelativeLabel(opportunity: Opportunity): string | null {
  if (!opportunity.postedAt) return null;
  const postedAt = new Date(opportunity.postedAt);
  if (isNaN(postedAt.getTime())) return null;
  const diff = Math.max(0, differenceInCalendarDays(new Date(), postedAt));
  if (diff === 0) return 'today';
  if (diff === 1) return '1d';
  return diff + 'd';
}

function cleanDescription(raw: string): string {
  return raw.replace(/<[^>]*>?/gm, '').trim();
}

export const JobCard = memo(({
  opportunity,
  isSaved = false,
  onPress,
  onSave,
  onApply,
  onOverflow,
}: JobCardProps) => {
  const { currentTheme } = useTheme();
  const colors = currentTheme.colors;
  const accent = colors.ffAccent;
  const accentInk = colors.accentInk;
  const [expanded, setExpanded] = useState(false);

  const handlePress = () => {
    haptic.light();
    onPress(opportunity);
  };

  const locationLabel = (opportunity.locations ?? []).filter(Boolean).join(', ');
  const metaParts = [
    opportunity.company,
    locationLabel || null,
    postedRelativeLabel(opportunity),
  ].filter(Boolean) as string[];
  const metaLine = metaParts.join(' \u00b7 ');

  const salaryLabel = formatSalary(opportunity);
  const typeLabel = getTypeDisplayLabel(opportunity);
  const description = opportunity.description ? cleanDescription(opportunity.description) : '';
  const skills = (opportunity.requiredSkills ?? []).slice(0, 3);
  const showReadMore = description.length > READ_MORE_THRESHOLD;
  const hasMatch = opportunity.matchScore !== undefined && opportunity.matchScore > 0;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.elevated,
          borderColor: colors.borderHairline,
        },
      ]}
    >
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={opportunity.title + ', ' + opportunity.company}
        style={({ pressed }) => [pressed && styles.pressed]}
      >
        <View style={styles.headerRow}>
          <CompanyLogo
            name={opportunity.company}
            website={opportunity.companyWebsite}
            applyLink={opportunity.applyLink}
            logoUrl={opportunity.companyLogoUrl}
            size={44}
          />
          <View style={styles.headerText}>
            <Text
              style={[styles.title, { color: colors.text }]}
              numberOfLines={2}
            >
              {opportunity.title}
            </Text>
            <Text
              style={[styles.metaLine, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              {metaLine}
            </Text>
          </View>
        </View>

        {(salaryLabel || typeLabel) ? (
          <View style={styles.chipRow}>
            {salaryLabel ? (
              <View style={[styles.chip, { backgroundColor: colors.surfaceMuted }]}>
                <IndianRupee size={12} color={colors.textMuted} />
                <Text style={[styles.chipText, { color: colors.text }]} numberOfLines={1}>
                  {salaryLabel}
                </Text>
              </View>
            ) : null}
            {typeLabel ? (
              <View style={[styles.chip, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.chipText, { color: colors.textMuted }]} numberOfLines={1}>
                  {typeLabel}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Pressable>

      {!!description && (
        <>
          <RichText
            text={description}
            style={[styles.description, { color: colors.text }]}
            linkStyle={{ color: accent }}
            numberOfLines={expanded ? undefined : 2}
          />
          {showReadMore ? (
            <Pressable
              onPress={() => {
                haptic.light();
                setExpanded(prev => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Show less' : 'Read more'}
              hitSlop={8}
              style={styles.readMore}
            >
              <Text style={[styles.readMoreText, { color: accent }]}>
                {expanded ? 'Show less' : 'Read more'}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}

      {skills.length > 0 ? (
        <Pressable
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={opportunity.title + ', ' + opportunity.company}
          style={({ pressed }) => [styles.skillRow, pressed && styles.pressed]}
        >
          {skills.map((skill, i) => (
            <View key={i} style={[styles.skillChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.borderHairline }]}>
              <Text style={[styles.skillChipText, { color: colors.textMuted }]} numberOfLines={1}>
                {skill}
              </Text>
            </View>
          ))}
        </Pressable>
      ) : null}

      <View style={styles.bottomRow}>
        <View style={styles.matchWrap}>
          {hasMatch ? (
            <>
              <Zap size={13} color={colors.primary} />
              <Text style={[styles.matchText, { color: colors.primary }]}>
                {opportunity.matchScore}% match
              </Text>
            </>
          ) : null}
        </View>

        <View style={styles.actions}>
          <Pressable
            onPress={() => {
              haptic.medium();
              onSave(opportunity);
            }}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? 'Remove from saved' : 'Save job'}
            accessibilityState={{ selected: isSaved }}
            hitSlop={8}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Bookmark
              size={20}
              color={isSaved ? colors.primary : colors.textMuted}
              fill={isSaved ? colors.primary : 'none'}
            />
          </Pressable>

          {onOverflow ? (
            <Pressable
              onPress={() => {
                haptic.light();
                onOverflow(opportunity);
              }}
              accessibilityRole="button"
              accessibilityLabel="More options"
              hitSlop={8}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            >
              <MoreHorizontal size={20} color={colors.textMuted} />
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              haptic.light();
              onApply(opportunity);
            }}
            accessibilityRole="button"
            accessibilityLabel={'Apply to ' + opportunity.company}
            hitSlop={4}
            style={({ pressed }) => [
              styles.applyButton,
              { backgroundColor: accent },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.applyText, { color: accentInk }]}>Apply</Text>
            <ExternalLink size={14} color={accentInk} />
          </Pressable>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 20,
    marginBottom: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.7,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  metaLine: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    marginTop: 2,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 12,
  },
  readMore: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingVertical: 2,
  },
  readMoreText: {
    fontSize: 12,
    fontWeight: '700',
  },
  skillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  skillChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  skillChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 12,
  },
  matchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  matchText: {
    fontSize: 13,
    fontWeight: '800',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9999,
  },
  applyText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
