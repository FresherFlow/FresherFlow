import React, { memo } from 'react';
import { Opportunity } from '@fresherflow/types';
import { JobCard } from '@/system/components/JobCard';

interface Props {
  opportunity: Opportunity & { matchScore?: number; isEligible?: boolean };
  onPress: (opportunity: Opportunity) => void;
  onApply: (opportunity: Opportunity) => void;
  onSave: (opportunity: Opportunity) => void;
  isSaved?: boolean;
}

/**
 * Thin wrapper kept for existing feed call sites. Every feedCardStyle value
 * (including the retired 'twitter' style) renders the classic JobCard.
 */
export const JobPost = memo(({
  opportunity,
  onPress,
  onApply,
  onSave,
  isSaved = false,
}: Props) => (
  <JobCard
    opportunity={opportunity}
    isSaved={isSaved}
    onPress={onPress}
    onSave={onSave}
    onApply={onApply}
  />
));
