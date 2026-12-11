import GovernmentDetailSkeleton from './_components/GovernmentDetailSkeleton';

/**
 * Route loading state for govt detail navigation. Without this file the
 * segment falls back to govt/loading.tsx — the LIST skeleton (search bar +
 * job cards) — which mismatched the detail layout completely.
 */
export default function GovernmentJobDetailLoading() {
    return <GovernmentDetailSkeleton />;
}