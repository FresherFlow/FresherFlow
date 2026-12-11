'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/ui/Dialog';
import CompanyLogo from '@/features/companies/components/CompanyLogo';
import {
  ArrowTopRightOnSquareIcon,
  MapPinIcon,
  CodeBracketIcon,
  EyeIcon,
  SparklesIcon,
  CheckCircleIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { toSafeOutboundUrl } from '@/lib/utils/safeOutboundUrl';

interface PayloadModalData {
 id: string;
 title?: string;
 company?: string;
 applyLink?: string;
 apply_link?: string;
 sourceLink?: string;
 requiredSkills?: string[];
 required_skills?: string[];
 locations?: string[];
 location?: string;
 type?: string;
 atsType?: string;
 status?: string;
 description?: string;
}

interface PayloadModalProps {
 open: boolean;
 data: PayloadModalData | null;
 onClose: () => void;
 title?: string;
 onApprove?: (id: string) => void;
 onReject?: (id: string) => void;
 onPublish?: (id: string) => void;
}

export function PayloadModal({
 open,
 data,
 onClose,
 title,
 onApprove,
 onReject,
 onPublish,
}: PayloadModalProps) {
 const [viewMode, setViewMode] = useState<'structured' | 'json'>('structured');

 if (!data) return null;

 const isJob = Boolean(data && typeof data === 'object' && (data.title || data.company));
 const jobTitle = data.title || 'Job Inspector';
 const companyName = data.company || '';
 const applyLink = data.applyLink || data.apply_link || data.sourceLink;
 const skills: string[] = Array.isArray(data.requiredSkills)
 ? data.requiredSkills
 : Array.isArray(data.required_skills)
 ? data.required_skills
 : [];
 const locations: string[] = Array.isArray(data.locations)
 ? data.locations
 : data.location
 ? [data.location]
 : [];
 const jobType = data.type || (data.atsType ? `ATS: ${data.atsType}` : 'JOB');
 const status = data.status || '';

 return (
 <Dialog open={open} onOpenChange={(val) => { if (!val) onClose(); }}>
 <DialogContent className="max-w-2xl max-h-96 flex flex-col">
 <DialogHeader>
 <div className="flex items-start justify-between gap-3">
 <div className="flex items-center gap-3 min-w-0">
 {companyName && (
 <CompanyLogo companyName={companyName} className="w-10 h-10 shrink-0" />
 )}
 <div className="min-w-0">
 <DialogTitle>
 {title || jobTitle}
 </DialogTitle>
 {companyName && (
 <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
 <span className="font-medium text-foreground">{companyName}</span>
 {jobType && (
 <span className="px-1.5 py-0.5 rounded bg-muted text-xs font-semibold tracking-wider text-muted-foreground border border-border/50">
 {jobType}
 </span>
 )}
 {status && (
 <span className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-bold tracking-wider border border-primary/20">
 {status.charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, ' ')}
 </span>
 )}
 </div>
 )}
 </div>
 </div>

 {toSafeOutboundUrl(applyLink) && (
 <a
 href={toSafeOutboundUrl(applyLink) ?? undefined}
 target="_blank"
 rel="noreferrer"
 className="px-3 py-1.5 rounded-lg bg-muted text-foreground hover:bg-primary/20 text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer"
 >
 <span>Apply Link</span>
 <ArrowTopRightOnSquareIcon className="w-3.5 h-3.5" />
 </a>
 )}
 </div>

 {/* Toggle view mode */}
 {isJob && (
 <div className="flex items-center gap-1 mt-3 bg-muted/40 p-1 rounded-lg border border-border/40 w-fit text-xs">
 <button
 onClick={() => setViewMode('structured')}
 className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
 viewMode === 'structured'
 ? 'bg-card text-foreground shadow-xs font-semibold'
 : 'text-muted-foreground hover:text-foreground'
 }`}
 >
 <EyeIcon className="w-3.5 h-3.5" />
 Structured
 </button>
 <button
 onClick={() => setViewMode('json')}
 className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
 viewMode === 'json'
 ? 'bg-card text-foreground shadow-xs font-semibold'
 : 'text-muted-foreground hover:text-foreground'
 }`}
 >
 <CodeBracketIcon className="w-3.5 h-3.5" />
 Raw JSON
 </button>
 </div>
 )}
 </DialogHeader>

 {/* Content Body */}
 <div className="flex-1 overflow-y-auto py-3 space-y-4 text-xs">
 {viewMode === 'json' || !isJob ? (
 <div className="p-4 bg-muted/30 rounded-lg border border-border/60 text-xs text-foreground">
 <pre className="whitespace-pre-wrap break-all">{JSON.stringify(data, null, 2)}</pre>
 </div>
 ) : (
 <>
 {/* Locations & Metadata Grid */}
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <div className="p-3 rounded-lg bg-muted/20 border border-border/40 space-y-1">
 <span className="text-xs text-muted-foreground flex items-center gap-1">
 <MapPinIcon className="w-3.5 h-3.5 text-primary" /> Locations
 </span>
 <div className="flex gap-1.5 flex-wrap">
 {locations.length > 0 ? (
 locations.map((loc) => (
 <span key={loc} className="px-2 py-0.5 rounded bg-card text-foreground border border-border/60 font-medium">
 {loc}
 </span>
 ))
 ) : (
 <span className="text-muted-foreground italic">Not specified</span>
 )}
 </div>
 </div>

 <div className="p-3 rounded-lg bg-muted/20 border border-border/40 space-y-1">
 <span className="text-xs text-muted-foreground">Job Status & ID</span>
 <div className="text-foreground font-medium truncate">
 ID: <span className="text-muted-foreground">{data.id || '-'}</span>
 </div>
 </div>
 </div>

 {/* Skills section */}
 <div className="p-3 rounded-lg bg-muted/20 border border-border/40 space-y-2">
 <span className="text-xs text-muted-foreground font-semibold">Extracted Skills</span>
 <div className="flex gap-1.5 flex-wrap">
 {skills.length > 0 ? (
 skills.map((skill) => (
 <span
 key={skill}
 className="px-2 py-0.5 rounded-md bg-muted text-foreground border border-primary/20 font-medium"
 >
 {skill}
 </span>
 ))
 ) : (
 <span className="text-muted-foreground italic">No explicit skills listed</span>
 )}
 </div>
 </div>

 {/* Description preview if present */}
 {data.description && (
 <div className="p-3 rounded-lg bg-muted/20 border border-border/40 space-y-1">
 <span className="text-xs text-muted-foreground font-semibold">Description Preview</span>
 <p className="text-foreground leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto">
 {data.description}
 </p>
 </div>
 )}
 </>
 )}
 </div>

 {/* Footer Actions */}
 {isJob && (onApprove || onReject || onPublish) && (
 <div className="pt-3 border-t border-border/40 flex items-center justify-end gap-2">
 {status === 'PENDING_REVIEW' && (
 <>
 {onApprove && (
 <button
 onClick={() => { onApprove(data.id); onClose(); }}
 className="h-8 px-3 rounded-md bg-success hover:bg-success text-paper text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer"
 >
 <CheckCircleIcon className="w-3.5 h-3.5" />
 Approve & Publish
 </button>
 )}
 {onReject && (
 <button
 onClick={() => { onReject(data.id); onClose(); }}
 className="h-8 px-3 rounded-md border border-error/30 bg-error/10 hover:bg-error/20 text-foreground text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer"
 >
 <XCircleIcon className="w-3.5 h-3.5" />
 Reject
 </button>
 )}
 </>
 )}
 <button
 onClick={onClose}
 className="h-8 px-3 rounded-md border border-border/80 hover:bg-muted text-xs font-medium text-muted-foreground"
 >
 Close
 </button>
 </div>
 )}
 </DialogContent>
 </Dialog>
 );
}



