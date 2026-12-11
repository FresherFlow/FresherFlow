// Identical hex-append `alpha` already lives in editDemographicsUtils (same
// profile folder), so re-export it here instead of duplicating the body.
// Deliberately not the `@/theme` alpha, which converts hex to `rgba(...)`
// and would change the colour strings this screen emits.
export { alpha } from './editDemographicsUtils';
