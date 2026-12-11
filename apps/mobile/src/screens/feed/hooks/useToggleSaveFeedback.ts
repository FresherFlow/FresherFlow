import { useCallback } from 'react';
import * as Haptics from 'expo-haptics';
import { Opportunity } from '@fresherflow/types';
import { useToast } from '@/contexts/ToastContext';

/**
 * Save/unsave handler shared verbatim by ExploreScreen and
 * GovtExploreScreen: flips the saved state, fires a medium haptic
 * and confirms with the same toast copy.
 */
export function useToggleSaveFeedback(
    isSaved: (jobId: string) => boolean,
    toggleSave: (job: Opportunity) => void,
) {
    const { showSuccess } = useToast();

    return useCallback((opportunity: Opportunity) => {
        const wasSaved = isSaved(opportunity.id);
        toggleSave(opportunity);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        showSuccess(wasSaved ? 'Opportunity removed from saves' : 'Opportunity saved successfully!');
    }, [isSaved, toggleSave, showSuccess]);
}